"""Checks on what's inside the files the tools produce. test_routes.py only
proves each route answers; every case here once returned a 200 with a wrong,
leaky or broken file."""

import io
import json
import subprocess
import threading
import time

import fitz
import pikepdf
import pytest
from PIL import Image, ImageDraw

SECRET = "SECRET-4471"


def run(client, tool, pdf, **data):
    return client.post(f"/api/tools/{tool}", files={"file": ("in.pdf", pdf)}, data=data)


def page_texts(content):
    with fitz.open(stream=content, filetype="pdf") as doc:
        return [page.get_text().split("\n")[0] for page in doc]


def contains_anywhere(content, needle):
    """Look through every object in the file, reachable from a page or not."""
    raw, as_hex = needle.encode(), needle.encode().hex().encode()
    with pikepdf.open(io.BytesIO(content)) as pdf:
        for obj in pdf.objects:
            if needle in repr(obj):
                return True
            if isinstance(obj, pikepdf.Stream):
                data = obj.read_bytes()
                if raw in data or as_hex in data.lower():
                    return True
    return False


def add_text_field(page, name, value):
    widget = fitz.Widget()
    widget.field_name = name
    widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
    widget.rect = fitz.Rect(72, 300, 300, 320)
    widget.field_value = value
    page.add_widget(widget)


@pytest.fixture
def linked_pdf():
    """3 pages. Page 1 links to page 2, like a table of contents does, and
    page 2 holds text and a form field value that must go when it's deleted."""
    doc = fitz.open()
    for i in range(3):
        doc.new_page().insert_text((72, 72), f"Page {i + 1}")
    doc[1].insert_text((72, 120), SECRET)
    doc[0].insert_link(
        {"kind": fitz.LINK_GOTO, "from": fitz.Rect(72, 60, 200, 90), "page": 1, "to": fitz.Point(0, 0)}
    )
    add_text_field(doc[0], "kept", "kept value")
    add_text_field(doc[1], "gone", "FIELD-9920")
    with pikepdf.open(io.BytesIO(doc.tobytes())) as pdf:
        # One parent over both fields, as form designers usually produce.
        parent = pdf.make_indirect(
            pikepdf.Dictionary(T=pikepdf.String("form"), Kids=pikepdf.Array(list(pdf.Root.AcroForm.Fields)))
        )
        for kid in parent.Kids:
            kid.Parent = parent
        pdf.Root.AcroForm.Fields = pikepdf.Array([parent])
        out = io.BytesIO()
        pdf.save(out)
    return out.getvalue()


# ---- deleted pages are really gone ----

@pytest.mark.parametrize(
    "tool, options",
    [
        ("organize-pdf", {"delete_pages": "2"}),
        ("organize-pdf", {"order": "3,1"}),
        ("split-pdf", {"mode": "pages", "pages": "1"}),
    ],
)
def test_removed_pages_leave_nothing_behind(client, linked_pdf, tool, options):
    assert contains_anywhere(linked_pdf, SECRET) and contains_anywhere(linked_pdf, "FIELD-9920")
    res = run(client, tool, linked_pdf, **options)
    assert res.status_code == 200
    assert not contains_anywhere(res.content, SECRET)
    assert not contains_anywhere(res.content, "FIELD-9920")


# ---- organize ----

def test_organize_follows_the_given_order(client, linked_pdf):
    res = run(client, "organize-pdf", linked_pdf, order="3,1,2")
    assert page_texts(res.content) == ["Page 3", "Page 1", "Page 2"]


def test_organize_duplicates_and_rotates_individual_pages(client, linked_pdf):
    res = run(client, "organize-pdf", linked_pdf, order="1,1,3", rotations="0,90,270")
    assert page_texts(res.content) == ["Page 1", "Page 1", "Page 3"]
    with fitz.open(stream=res.content, filetype="pdf") as doc:
        assert [page.rotation for page in doc] == [0, 90, 270]


@pytest.mark.parametrize("rotations", ["90", "0,45,0", "a,b,c"])
def test_organize_rejects_bad_rotations(client, linked_pdf, rotations):
    assert run(client, "organize-pdf", linked_pdf, order="1,2,3", rotations=rotations).status_code == 400


def test_rotate_keeps_form_fields(client, linked_pdf):
    res = run(client, "rotate-pdf", linked_pdf, degrees="90")
    with pikepdf.open(io.BytesIO(res.content)) as pdf:
        assert "/AcroForm" in pdf.Root


# ---- redaction ----

@pytest.fixture
def secret_everywhere_pdf():
    doc = fitz.open()
    for _ in range(2):
        doc.new_page().insert_text((72, 72), f"Ref {SECRET} end")
    doc.set_metadata({"title": f"File for {SECRET}"})
    doc.set_xml_metadata(f"<x:xmpmeta xmlns:x='adobe:ns:meta/'>{SECRET}</x:xmpmeta>")
    doc.set_toc([[1, f"About {SECRET}", 1]])
    for page in doc:
        page.add_text_annot((200, 200), f"Note on {SECRET}")
    add_text_field(doc[0], "ref", SECRET)
    doc[0].insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(72, 400, 200, 420), "uri": f"https://x.test/{SECRET}"})
    return doc.tobytes()


def test_redact_removes_text_from_everywhere_in_the_file(client, secret_everywhere_pdf):
    res = run(client, "redact-pdf", secret_everywhere_pdf, search_text=SECRET.lower())
    assert res.status_code == 200
    assert not contains_anywhere(res.content, SECRET)
    with fitz.open(stream=res.content, filetype="pdf") as doc:
        assert "Ref" in doc[0].get_text() and "end" in doc[0].get_text()


def test_redact_leaves_unselected_pages_alone(client, secret_everywhere_pdf):
    res = run(client, "redact-pdf", secret_everywhere_pdf, search_text=SECRET, pages="1")
    with fitz.open(stream=res.content, filetype="pdf") as doc:
        assert SECRET not in doc[0].get_text()
        assert SECRET in doc[1].get_text()
        assert [annot.info["content"] for annot in doc[1].annots()] == [f"Note on {SECRET}"]


def mark(page, x0, y0, x1, y1):
    """The areas payload for a box given in points on the page as shown."""
    view = page.rect
    return json.dumps([{
        "page": page.number + 1,
        "x": x0 / view.width * 100, "y": y0 / view.height * 100,
        "width": (x1 - x0) / view.width * 100, "height": (y1 - y0) / view.height * 100,
    }])  # fmt: skip


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_redact_area_removes_what_the_reader_sees_there(client, rotation):
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((100, 100), SECRET)
    page.insert_text((100, 400), "Keep me")
    add_text_field(page, "far away", "Keep this too")
    page.set_rotation(rotation)
    # Where the text ends up on screen once the page is turned.
    seen = (fitz.Rect(98, 85, 190, 106) * page.rotation_matrix).normalize()

    res = run(client, "redact-pdf", doc.tobytes(), areas=mark(page, *seen))
    assert res.status_code == 200
    assert not contains_anywhere(res.content, SECRET)
    with fitz.open(stream=res.content) as out:
        assert "Keep me" in out[0].get_text()
        assert [w.field_value for w in out[0].widgets()] == ["Keep this too"]
        shown = out[0].get_pixmap(clip=seen + (3, 3, -3, -3))
        assert set(shown.samples) == {0}, "the area should be solid black"


def test_redact_area_removes_form_fields_comments_and_picture_pixels(client):
    doc = fitz.open()
    page = doc.new_page()
    buf = io.BytesIO()
    Image.new("RGB", (595, 842), (0, 200, 0)).save(buf, "PNG")
    page.insert_image(page.rect, stream=buf.getvalue())
    add_text_field(page, "id", SECRET)  # 72,300 - 300,320
    page.add_text_annot((80, 305), SECRET)
    res = run(client, "redact-pdf", doc.tobytes(), areas=mark(page, 70, 298, 302, 330))
    assert not contains_anywhere(res.content, SECRET)
    with fitz.open(stream=res.content) as out:
        pix = fitz.Pixmap(out, out[0].get_images()[0][0])
        x, y = int(200 * pix.width / 595), int(315 * pix.height / 842)
        assert pix.pixel(x, y)[:3] != (0, 200, 0), "the picture still has its original pixels under the box"


def test_redact_several_texts_at_once(client):
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "Annie Ann ann@example.com keep")
    res = run(client, "redact-pdf", doc.tobytes(), search_text="Ann\nann@example.com\nAnnie")
    with fitz.open(stream=res.content) as out:
        assert out[0].get_text().split() == ["keep"]


def test_redact_drops_page_thumbnails_and_xfa_copies(client):
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), SECRET)
    add_text_field(doc[0], "name", "x")
    with pikepdf.open(io.BytesIO(doc.tobytes())) as pdf:
        pdf.pages[0].Thumb = pdf.make_stream(b"\x00" * 48, Width=4, Height=4, ColorSpace=pikepdf.Name.DeviceRGB, BitsPerComponent=8)
        pdf.Root.AcroForm.XFA = pdf.make_stream(f"<data>{SECRET}</data>".encode())
        buf = io.BytesIO()
        pdf.save(buf)
    res = run(client, "redact-pdf", buf.getvalue(), search_text=SECRET)
    assert res.status_code == 200
    assert not contains_anywhere(res.content, SECRET)
    with pikepdf.open(io.BytesIO(res.content)) as pdf:
        assert "/Thumb" not in pdf.pages[0]


def test_redact_removes_accessibility_copies_inside_the_page(client):
    """/ActualText repeats the words next to the drawing instructions."""
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), SECRET)
    with pikepdf.open(io.BytesIO(doc.tobytes())) as pdf:
        page = pdf.pages[0]
        content = b"".join(s.read_bytes() for s in ([page.Contents] if isinstance(page.Contents, pikepdf.Stream) else page.Contents))
        page.Contents = pdf.make_stream(f"/Span <</ActualText ({SECRET})>> BDC\n".encode() + content + b"\nEMC")
        buf = io.BytesIO()
        pdf.save(buf)
    whole_line = json.dumps([{"page": 1, "x": 10, "y": 6, "width": 40, "height": 4}])
    for request in ({"search_text": SECRET}, {"areas": whole_line}):
        res = run(client, "redact-pdf", buf.getvalue(), **request)
        assert res.status_code == 200
        assert not contains_anywhere(res.content, SECRET), request


@pytest.mark.parametrize("areas", ["nonsense", "[{}]", '[{"page": 9, "x": 1, "y": 1, "width": 5, "height": 5}]', "5"])
def test_redact_rejects_bad_areas(client, sample_pdf, areas):
    assert run(client, "redact-pdf", sample_pdf.read_bytes(), areas=areas).status_code == 400


def test_redact_refuses_when_text_survives(client, sample_pdf, monkeypatch):
    import app.engine.redaction as redaction

    monkeypatch.setattr(redaction, "_redact_pages", lambda *args: 1)
    res = run(client, "redact-pdf", sample_pdf.read_bytes(), search_text="Hello")
    assert res.status_code == 422


# ---- compress ----

def picture(mode="RGB"):
    gradient = Image.linear_gradient("L").resize((900, 900))
    img = Image.merge("RGB", (gradient, gradient.rotate(90), gradient.rotate(180)))
    ImageDraw.Draw(img).ellipse((200, 200, 700, 700), fill=(255, 0, 0))
    img = img.convert(mode)
    if mode == "RGBA":
        img.putalpha(gradient)
    return img


@pytest.mark.parametrize("mode, fmt", [("RGB", "PNG"), ("RGB", "JPEG"), ("RGBA", "PNG"), ("L", "PNG"), ("CMYK", "JPEG")])
def test_custom_compress_keeps_pictures_recognisable(client, mode, fmt):
    buf = io.BytesIO()
    picture(mode).save(buf, fmt)
    doc = fitz.open()
    page = doc.new_page(width=400, height=400)
    page.insert_image(page.rect, stream=buf.getvalue())
    before = page.get_pixmap()

    res = run(client, "compress-pdf", doc.tobytes(), level="custom", target_size_kb="12")
    with fitz.open(stream=res.content, filetype="pdf") as out:
        after = out[0].get_pixmap()
    mean_difference = sum(abs(a - b) for a, b in zip(before.samples, after.samples)) / len(before.samples)
    assert mean_difference < 10


def test_compress_never_returns_a_bigger_file(client):
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "tiny")
    original = doc.tobytes(garbage=4, deflate=True, clean=True, use_objstms=True)
    res = run(client, "compress-pdf", original, level="recommended")
    assert res.content == original
    assert res.headers["x-reduction-percent"] == "0.0"


@pytest.mark.parametrize("level", ["extreme", "recommended", "low"])
def test_every_level_shrinks_a_photo_shown_small(client, level):
    buf = io.BytesIO()
    Image.effect_noise((1600, 1200), 40).convert("RGB").save(buf, "JPEG", quality=95)
    doc = fitz.open()
    doc.new_page().insert_image(fitz.Rect(40, 40, 340, 265), stream=buf.getvalue())
    original = doc.tobytes()
    assert len(run(client, "compress-pdf", original, level=level).content) < len(original) * 0.8


def test_custom_size_uses_the_room_it_is_given(client):
    """Not just under the target: as close to it as the quality steps allow."""
    buf = io.BytesIO()
    Image.effect_noise((1600, 1200), 40).convert("RGB").save(buf, "JPEG", quality=95)
    doc = fitz.open()
    page = doc.new_page()
    page.insert_image(page.rect, stream=buf.getvalue())
    size = len(run(client, "compress-pdf", doc.tobytes(), level="custom", target_size_kb="300").content)
    assert 150 * 1024 < size <= 300 * 1024


def test_compress_keeps_form_fields(client):
    doc = fitz.open()
    add_text_field(doc.new_page(), "name", "typed")
    with fitz.open(stream=run(client, "compress-pdf", doc.tobytes(), level="extreme").content) as out:
        assert [widget.field_value for widget in out[0].widgets()] == ["typed"]


# ---- watermark ----

def test_image_watermark_respects_opacity(client, sample_pdf):
    buf = io.BytesIO()
    Image.new("RGB", (100, 100), (255, 0, 0)).save(buf, "PNG")
    centre = {}
    for opacity in ("0.1", "1"):
        res = client.post(
            "/api/tools/watermark",
            files={"file": ("in.pdf", sample_pdf.read_bytes()), "image": ("mark.png", buf.getvalue())},
            data={"watermark_type": "image", "opacity": opacity},
        )
        with fitz.open(stream=res.content, filetype="pdf") as doc:
            pix = doc[0].get_pixmap()
            centre[opacity] = pix.pixel(pix.width // 2, pix.height // 2)
    assert centre["1"] == (255, 0, 0)
    assert centre["0.1"][1] > 200


@pytest.mark.parametrize("text, rotation", [("CONFIDENTIAL", "90"), ("DO NOT DISTRIBUTE OUTSIDE THE COMPANY " * 4, "0")])
def test_text_watermark_is_actually_drawn(client, sample_pdf, text, rotation):
    res = run(client, "watermark", sample_pdf.read_bytes(), text=text, rotation=rotation)
    with fitz.open(stream=res.content, filetype="pdf") as doc:
        assert text.split()[0] in doc[0].get_text()


# ---- bad input and missing pieces ----

@pytest.mark.parametrize("tool", ["compress-pdf", "rotate-pdf", "pdf-to-word", "pdf-to-html", "repair-pdf"])
def test_locked_pdf_gets_a_clear_message(client, encrypted_pdf, tool):
    res = run(client, tool, encrypted_pdf.read_bytes())
    assert res.status_code == 400
    assert "password-protected" in res.json()["detail"]


def test_file_that_is_not_a_pdf_gets_a_clear_message(client):
    res = run(client, "rotate-pdf", b"just text")
    assert res.status_code == 400
    assert "isn't a readable PDF" in res.json()["detail"]


@pytest.mark.parametrize("pages", ["abc", "1-5-7", "0", "1-999999999999"])
def test_bad_page_specs_fail_fast(client, sample_pdf, pages):
    started = time.monotonic()
    assert run(client, "rotate-pdf", sample_pdf.read_bytes(), pages=pages).status_code == 400
    assert time.monotonic() - started < 2


def test_pdf_to_jpg_rejects_extreme_dpi(client, sample_pdf):
    assert run(client, "pdf-to-jpg", sample_pdf.read_bytes(), dpi="100000").status_code == 400


@pytest.mark.parametrize(
    "error, status", [(FileNotFoundError("soffice"), 503), (subprocess.TimeoutExpired("soffice", 120), 504)]
)
def test_office_conversion_failures_are_explained(client, sample_docx, monkeypatch, error, status):
    def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr("app.office.subprocess.run", fail)
    with open(sample_docx, "rb") as f:
        res = client.post("/api/tools/word-to-pdf", files={"file": f})
    assert res.status_code == status


def test_result_headers_are_readable_cross_origin(client, sample_pdf):
    with open(sample_pdf, "rb") as f:
        res = client.post("/api/tools/repair-pdf", files={"file": f}, headers={"Origin": "http://localhost:3000"})
    exposed = res.headers["access-control-expose-headers"]
    assert "Content-Disposition" in exposed and "X-Recovered-Pages" in exposed


def test_server_keeps_answering_during_a_long_job(sample_docx, monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import app

    started, finish = threading.Event(), threading.Event()

    def slow_conversion(src, target_ext, job_dir, options):
        started.set()
        finish.wait(10)
        out = job_dir / f"out.{target_ext}"
        out.write_bytes(b"done")
        return out

    monkeypatch.setattr("app.routers.convert.convert_with_libreoffice", slow_conversion)
    with TestClient(app) as shared_loop_client:  # entered, so both requests share one event loop
        payload = sample_docx.read_bytes()
        job = threading.Thread(
            target=lambda: shared_loop_client.post("/api/tools/word-to-pdf", files={"file": ("a.docx", payload)})
        )
        job.start()
        assert started.wait(5)
        before = time.monotonic()
        assert shared_loop_client.get("/api/health").status_code == 200
        assert time.monotonic() - before < 2
        finish.set()
        job.join()
