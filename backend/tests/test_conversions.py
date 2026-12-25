"""What the format converters actually put in their files."""

import io
import subprocess
import zipfile

import fitz
import openpyxl
import pikepdf
import pytest
from docx import Document
from docx.shared import RGBColor
from PIL import Image
from pptx import Presentation

from app.engine import ToolError
from app.engine.pages import parse_page_sequence
from app.engine.typed_cells import typed_cell
from app.languages import LANGUAGES


def run(client, tool, pdf, name="in.pdf", **data):
    res = client.post(f"/api/tools/{tool}", files={"file": (name, pdf)}, data=data)
    assert res.status_code == 200, res.text
    return res


ROWS = [
    ["Item", "Description", "Qty", "Amount"],
    ["00417", "Steel bracket, small", "12", "1,054.50"],
    ["00981", "Hex bolt M8 x 40", "200", "(70.00)"],
    ["01102", "Delivery", "1", "12.5%"],
]


def build_report(ruled=True):
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((60, 70), "Quarterly report", fontsize=24)
    page.insert_text((60, 110), "Summary", fontsize=16, fontname="hebo")
    page.insert_textbox(
        fitz.Rect(60, 125, 540, 200),
        "Revenue grew steadily through the third quarter, led by strong demand in the northern region and a better "
        "than expected renewal rate among existing customers.",
        fontsize=11,
    )
    for i, text in enumerate(("First point", "Second point")):
        page.insert_text((60, 215 + i * 16), "•", fontname="china-s", fontsize=11)
        page.insert_text((75, 215 + i * 16), text, fontsize=11)
    xs = [60, 130, 330, 420, 540]
    for r, row in enumerate(ROWS):
        for x, text in zip(xs, row):
            page.insert_text((x + 4, 300 + r * 20), text, fontsize=11, fontname="hebo" if r == 0 else "helv")
    if ruled:
        for x in xs:
            page.draw_line((x, 285), (x, 365))
        for r in range(5):
            page.draw_line((60, 285 + r * 20), (540, 285 + r * 20))
    page.insert_text((60, 420), "Colour", fontsize=11, color=(1, 0, 0))
    return doc


@pytest.fixture(params=[True, False], ids=["ruled", "unruled"])
def report(request):
    return build_report(request.param).tobytes()


# ---- Excel ----

def test_excel_gets_real_cells_and_numbers(client, report):
    sheet = openpyxl.load_workbook(io.BytesIO(run(client, "pdf-to-excel", report).content)).worksheets[0]
    rows = [row for row in sheet.iter_rows() if row[1].value is not None]
    assert [[cell.value for cell in row[:4]] for row in rows] == [
        ["Item", "Description", "Qty", "Amount"],
        ["00417", "Steel bracket, small", 12, 1054.5],  # The code keeps its zeros.
        ["00981", "Hex bolt M8 x 40", 200, -70],
        ["01102", "Delivery", 1, 0.125],
    ]
    assert rows[1][3].number_format == "#,##0.00"
    assert rows[3][3].number_format == "0.0%"
    assert any(cell.value == "Quarterly report" for cell in sheet["A"]), "text around the table is kept"


def test_excel_never_turns_text_into_formulas(client):
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), '=HYPERLINK("http://evil.example","Click")')
    cell = openpyxl.load_workbook(io.BytesIO(run(client, "pdf-to-excel", doc.tobytes()).content)).worksheets[0]["A1"]
    assert cell.data_type == "s"


@pytest.mark.parametrize("text, value, number_format", [
    ("1,284", 1284, "#,##0"),
    ("-3.1%", -0.031, "0.0%"),
    ("(1,234.50)", -1234.5, "#,##0.00;(#,##0.00)"),
    ("RM 1,200.00", 1200, '"RM "#,##0.00'),
    ("$5", 5, '"$"#,##0'),
    ("1.234,56", 1234.56, "#,##0.00"),
    ("\u22124", -4, "General"),
    ("0", 0, "General"),
    ("0.5", 0.5, "0.0"),
    ("00417", "00417", "General"),
    ("4111111111111111", "4111111111111111", "General"),
    ("012-345 6789", "012-345 6789", "General"),
    ("2026-03-31", "2026-03-31", "General"),
    ("(12", "(12", "General"),
    ("12)", "12)", "General"),
    ("1,23", "1,23", "General"),
    ("", "", "General"),
])  # fmt: skip
def test_typed_cell(text, value, number_format):
    assert typed_cell(text) == (value, number_format)


# ---- Word ----

def test_word_keeps_tables_styles_and_colours(client):
    document = Document(io.BytesIO(run(client, "pdf-to-word", build_report().tobytes()).content))
    assert [[cell.text.strip() for cell in row.cells] for row in document.tables[0].rows] == ROWS
    runs = {run.text.strip(): run for p in document.paragraphs for run in p.runs}
    assert runs["Summary"].bold
    assert runs["Colour"].font.color.rgb == RGBColor(255, 0, 0)
    assert "exact" not in document.element.xml.split("<w:trHeight")[1][:80], "fixed rows hide wrapped text"


def test_word_still_gets_all_the_text_when_layout_fails(client, monkeypatch):
    def broken(self, out, **kwargs):
        Document().save(out)  # What pdf2docx does when it skips every page.

    monkeypatch.setattr("app.engine.word.Converter.convert", broken)
    document = Document(io.BytesIO(run(client, "pdf-to-word", build_report().tobytes()).content))
    assert [p.text for p in document.paragraphs if p.style.name.startswith("Heading")] == ["Quarterly report", "Summary"]
    assert [p.text for p in document.paragraphs if p.style.name == "List Bullet"] == ["First point", "Second point"]
    assert document.tables[0].cell(1, 1).text == "Steel bracket, small"


# ---- PowerPoint ----

def test_powerpoint_paragraphs_are_one_editable_box(client):
    deck = Presentation(io.BytesIO(run(client, "pdf-to-powerpoint", build_report().tobytes()).content))
    boxes = {shape.text_frame.text: shape for shape in deck.slides[0].shapes if shape.has_text_frame}
    paragraph = next(text for text in boxes if text.startswith("Revenue"))
    assert paragraph.endswith("rate among existing customers.")
    assert "  " not in paragraph and "northern region" in paragraph
    assert boxes["Summary"].text_frame.paragraphs[0].runs[0].font.bold
    assert boxes["Summary"].text_frame.paragraphs[0].runs[0].font.name == "Arial"
    assert "Steel bracket, small" in boxes
    # The table's lines come along as a picture behind the text, without the words.
    assert [shape.shape_type for shape in deck.slides[0].shapes].count(13) == 1


def test_powerpoint_handles_pages_of_different_sizes(client):
    doc = fitz.open()
    doc.new_page(width=600, height=400).insert_text((50, 50), "one")
    doc.new_page(width=1200, height=1600).insert_text((1100, 1580), "two")
    deck = Presentation(io.BytesIO(run(client, "pdf-to-powerpoint", doc.tobytes()).content))
    for slide in deck.slides:
        for shape in slide.shapes:
            assert 0 <= shape.left <= deck.slide_width and 0 <= shape.top <= deck.slide_height


# ---- Markdown and HTML ----

def test_markdown_structure(client, report):
    text = run(client, "pdf-to-markdown", report).content.decode()
    assert "# Quarterly report\n\n## Summary\n\n" in text
    assert "northern region and a better than expected" in text, "lines of one paragraph are joined"
    assert "- First point\n- Second point" in text
    assert "| Item | Description | Qty | Amount |\n| --- | --- | --- | --- |\n| 00417 |" in text


def test_markdown_and_html_escape_what_the_pdf_says(client):
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "<script>alert(1)</script> *not bold* snake_case")
    assert "<script>" not in run(client, "pdf-to-html", doc.tobytes()).text
    text = run(client, "pdf-to-markdown", doc.tobytes()).text
    assert "\\<script>" in text and "\\*not bold\\*" in text and "snake_case" in text


def test_html_has_tables_lists_links_and_pictures(client, sample_jpg):
    doc = build_report()
    page = doc[0]
    page.insert_image(fitz.Rect(60, 500, 260, 650), filename=str(sample_jpg))
    page.insert_text((60, 700), "Visit us", fontsize=11)
    page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(58, 688, 110, 704), "uri": "https://example.com/a?b=1&c=2"})
    html = run(client, "pdf-to-html", doc.tobytes(), name="My <report>.pdf").text
    assert "<title>My &lt;report&gt;</title>" in html
    assert "<h1>Quarterly report</h1>" in html
    assert "<li>First point</li>\n<li>Second point</li>\n</ul>" in html
    assert "<th>Description</th>" in html and "<td>Steel bracket, small</td>" in html
    assert '<a href="https://example.com/a?b=1&amp;c=2">Visit us</a>' in html
    assert 'src="data:image/jpeg;base64,' in html


def test_two_columns_of_prose_are_not_a_table(client):
    doc = fitz.open()
    page = doc.new_page()
    words = "The committee reviewed every proposal in detail before the final vote was taken on Friday. " * 4
    page.insert_textbox(fitz.Rect(50, 72, 285, 500), words, fontsize=11)
    page.insert_textbox(fitz.Rect(310, 72, 545, 500), words, fontsize=11)
    assert "|" not in run(client, "pdf-to-markdown", doc.tobytes()).text


# ---- scans ----

def scan_of(doc):
    scan = fitz.open()
    for page in doc:
        new = scan.new_page(width=page.rect.width, height=page.rect.height)
        new.insert_image(new.rect, stream=page.get_pixmap(dpi=200).tobytes("jpeg"))
    return scan.tobytes()


def test_scans_are_read_before_converting(client):
    res = run(client, "pdf-to-excel", scan_of(build_report()), language="eng")
    assert res.headers["x-scanned-pages"] == "1"
    sheet = openpyxl.load_workbook(io.BytesIO(res.content)).worksheets[0]
    values = [cell.value for row in sheet.iter_rows() for cell in row]
    assert "Steel bracket, small" in values and 1054.5 in values and 200 in values


def test_scanned_word_is_text_not_a_picture_of_the_page(client):
    res = run(client, "pdf-to-word", scan_of(build_report()))
    document = Document(io.BytesIO(res.content))
    assert "Revenue grew steadily" in "\n".join(p.text for p in document.paragraphs)
    assert not document.inline_shapes


def test_ocr_takes_several_languages(client, scanned_pdf):
    run(client, "ocr-pdf", scanned_pdf.read_bytes(), language="eng+msa", straighten="true")
    for bad in ("eng+xyz", "", "eng+msa+jpn+kor"):
        res = client.post("/api/tools/ocr-pdf", files={"file": ("a.pdf", scanned_pdf.read_bytes())}, data={"language": bad or ","})
        assert res.status_code == 400


def test_every_offered_language_is_installed():
    installed = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True).stdout.split()
    assert not set(LANGUAGES) - set(installed)


# ---- Office to PDF ----

def test_office_fonts_and_scripts_survive(client):
    """The server once had no fonts: Calibri became Times, and Chinese and
    Japanese disappeared."""
    document = Document()
    for font, text in (("Calibri", "Calibri text"), ("Arial", "Arial text"), ("Cambria", "Cambria text")):
        document.add_paragraph().add_run(text).font.name = font
    for text in ("谢谢您的支持", "ご支援ありがとう", "감사합니다", "நன்றி", "ขอบคุณ", "شكرا"):
        document.add_paragraph(text)
    buf = io.BytesIO()
    document.save(buf)
    with fitz.open(stream=run(client, "word-to-pdf", buf.getvalue(), name="in.docx").content) as pdf:
        fonts = {font[3].split("+")[-1] for page in pdf for font in page.get_fonts()}
        assert {name.split("-")[0] for name in fonts} >= {"Carlito", "LiberationSans", "Caladea"}
        # A missing glyph is glyph 0, whatever the text layer claims.
        missing = [chr(char[0]) for page in pdf for span in page.get_texttrace() for char in span["chars"] if char[1] == 0]
        assert not missing


# ---- images ----

def jpeg(size, orientation=None):
    """A photo that's red on top. With an orientation it's stored turned."""
    image = Image.new("RGB", size, "blue")
    image.paste("red", (0, 0, size[0], size[1] // 2))
    exif = Image.Exif()
    if orientation:
        exif[0x0112] = orientation
        image = image.transpose({6: Image.Transpose.ROTATE_90, 8: Image.Transpose.ROTATE_270, 3: Image.Transpose.ROTATE_180}[orientation])
    buf = io.BytesIO()
    image.save(buf, "JPEG", exif=exif)
    return buf.getvalue()


@pytest.mark.parametrize("orientation", [None, 3, 6, 8])
def test_phone_photos_come_out_the_right_way_up(client, orientation):
    res = client.post("/api/tools/jpg-to-pdf", files=[("files", ("photo.jpg", jpeg((400, 300), orientation)))])
    with fitz.open(stream=res.content) as pdf:
        page = pdf[0]
        assert (page.rect.width, page.rect.height) == (400, 300)
        pix = page.get_pixmap()
        assert pix.pixel(200, 30)[0] > 200 and pix.pixel(200, 270)[2] > 200


def test_images_fit_the_chosen_page(client):
    buf = io.BytesIO()
    Image.new("RGBA", (300, 100), (0, 0, 255, 128)).save(buf, "WEBP")
    files = [("files", ("wide.webp", buf.getvalue())), ("files", ("tall.jpg", jpeg((300, 900))))]
    res = client.post("/api/tools/jpg-to-pdf", files=files, data={"page_size": "a4", "margin": "big"})
    with fitz.open(stream=res.content) as pdf:
        assert [(round(p.rect.width), round(p.rect.height)) for p in pdf] == [(842, 595), (595, 842)]
        for page in pdf:
            assert page.rect + (39, 39, -39, -39) in page.rect
            assert fitz.Rect(page.get_image_info()[0]["bbox"]) in page.rect + (39, 39, -39, -39)


def test_pdf_to_images_options(client, sample_pdf, image_heavy_pdf):
    archive = zipfile.ZipFile(io.BytesIO(run(client, "pdf-to-jpg", sample_pdf.read_bytes(), image_format="png", pages="1,3").content))
    assert archive.namelist() == ["page_1.png", "page_3.png"]
    res = run(client, "pdf-to-jpg", image_heavy_pdf.read_bytes(), mode="images")
    assert Image.open(io.BytesIO(res.content)).size == (800, 600), "original pixels, not a picture of the page"
    res = client.post("/api/tools/pdf-to-jpg", files={"file": ("a.pdf", sample_pdf.read_bytes())}, data={"mode": "images"})
    assert res.status_code == 404


# ---- PDF/A ----

@pytest.mark.parametrize("level", ["1", "2", "3"])
def test_pdfa_is_marked_embedded_and_complete(client, level):
    res = run(client, "pdf-to-pdfa", build_report().tobytes(), level=level)
    with pikepdf.open(io.BytesIO(res.content)) as pdf:
        with pdf.open_metadata() as metadata:
            assert metadata.pdfa_status == f"{level}B"
        assert pdf.Root.OutputIntents
    with fitz.open(stream=res.content) as pdf:
        assert "Steel bracket, small" in pdf[0].get_text()
        assert all(pdf.extract_font(font[0])[3] for font in pdf[0].get_fonts()), "every font is embedded"


def test_pdfa_never_returns_an_ordinary_pdf(client, sample_pdf, monkeypatch):
    monkeypatch.setattr("app.routers.pdfa.ocrmypdf.ocr", lambda src, out, **kw: out.write_bytes(src.read_bytes()))
    res = client.post("/api/tools/pdf-to-pdfa", files={"file": ("a.pdf", sample_pdf.read_bytes())})
    assert res.status_code == 422


# --- More file types, and spreadsheets that fit --------------------------------


def upload(client, slug, name, content, **data):
    return client.post(f"/api/tools/{slug}", files={"file": (name, content)}, data=data)


@pytest.mark.parametrize(
    ("slug", "name", "content"),
    [
        ("word-to-pdf", "notes.txt", "Quarterly notes".encode()),
        ("word-to-pdf", "notes.rtf", rb"{\rtf1\ansi Quarterly notes}"),
        ("excel-to-pdf", "notes.csv", "Item,Total\nQuarterly notes,12".encode()),
    ],
)
def test_more_office_types_convert(client, slug, name, content):
    res = upload(client, slug, name, content)
    assert res.status_code == 200, res.text
    assert "Quarterly notes" in fitz.open(stream=res.content)[0].get_text()


def test_office_tools_refuse_other_types(client):
    assert upload(client, "word-to-pdf", "notes.csv", b"a,b").status_code == 400


def test_wide_sheet_can_stay_on_one_page(client):
    book = openpyxl.Workbook()
    book.active.append([f"Column {i}" for i in range(40)])
    for row in range(120):
        book.active.append([row] * 40)
    out = io.BytesIO()
    book.save(out)
    printed = upload(client, "excel-to-pdf", "wide.xlsx", out.getvalue())
    fitted = upload(client, "excel-to-pdf", "wide.xlsx", out.getvalue(), layout="one-page")
    assert len(fitz.open(stream=printed.content)) > 3
    [page] = fitz.open(stream=fitted.content)
    assert "Column 0" in page.get_text() and "Column 39" in page.get_text()
    assert upload(client, "excel-to-pdf", "wide.xlsx", out.getvalue(), layout="tiny").status_code == 400


def test_open_ended_page_ranges():
    assert parse_page_sequence("5-", 7) == [4, 5, 6]
    assert parse_page_sequence("3-1,2", 7) == [2, 1, 0, 1]
    for bad in ("8-", "-3", "a-"):
        with pytest.raises(ToolError):
            parse_page_sequence(bad, 7)


def test_searchable_scan_becomes_text_not_page_pictures(client):
    """What office scanners make: a picture of the page under invisible text."""
    source = build_report()
    doc = fitz.open()
    page = doc.new_page()
    page.insert_image(page.rect, pixmap=source[0].get_pixmap(dpi=100))
    page.insert_text((60, 70), "Quarterly report", fontsize=24, render_mode=3)
    page.insert_text((60, 110), "Revenue grew steadily.", fontsize=11, render_mode=3)
    res = run(client, "pdf-to-word", doc.tobytes())
    document = Document(io.BytesIO(res.content))
    assert res.headers["x-scanned-pages"] == "1"
    assert not document.inline_shapes
    assert "Revenue grew steadily." in "\n".join(p.text for p in document.paragraphs)
