"""The parts of Translate and Summarize that run as Python in the browser. The
server has no routes for them, so these call the engine itself."""

import json
import unicodedata

import fitz
import pytest

from app.engine import prepare, run
from app.engine.errors import ToolError


def read(path, tmp_path):
    facts = run("read-text", path, tmp_path / "text.json", {})
    return json.loads((tmp_path / "text.json").read_text()), facts


def translate(path, tmp_path, change, target="ms"):
    """Run Translate with `change` in place of the translator."""
    paragraphs, _ = read(path, tmp_path)
    translations = [change(p["html"]) if p["html"] else "" for p in paragraphs]
    out = tmp_path / "translated.pdf"
    run("translate-pdf", path, out, {"translations": json.dumps(translations), "target": target})
    return fitz.open(out)


def save(doc, tmp_path):
    path = tmp_path / "in.pdf"
    doc.save(path)
    return path


@pytest.fixture
def report(tmp_path):
    doc = fitz.open()
    page = doc.new_page()
    page.insert_htmlbox(
        (72, 60, 500, 400),
        "<h1>Yearly report</h1><p>Sales went up in the north, and the new office opened on time. The plan for next year is to hire "
        'four people and to move the archive. This is <b>urgent</b> and <span style="color:#c80000">private</span>.</p>',
    )
    for x, y, text in [(72, 500, "Region"), (300, 500, "Orders"), (72, 520, "North"), (300, 520, "1,284"), (72, 560, "me@example.com")]:
        page.insert_text((x, y), text)
    page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(72, 548, 160, 564), "uri": "mailto:me@example.com"})
    page.insert_text((560, 300), "Sideways note", rotate=90)
    return save(doc, tmp_path)


def test_text_is_read_as_paragraphs(report, tmp_path):
    paragraphs, facts = read(report, tmp_path)
    texts = [p["text"] for p in paragraphs]
    assert texts[0] == "Yearly report"
    assert texts[1].startswith("Sales went up") and texts[1].endswith("and private.")
    assert {"Region", "Orders", "North"} <= set(texts)
    assert facts["X-Sideways-Lines"] == "1"


def test_numbers_and_addresses_are_not_sent_to_the_translator(report, tmp_path):
    html = {p["text"]: p["html"] for p in read(report, tmp_path)[0]}
    assert html["1,284"] == html["me@example.com"] == ""
    assert html["North"] == "North"


def test_translation_replaces_the_original(report, tmp_path):
    doc = translate(report, tmp_path, lambda html: html.replace("Sales went up", "Jualan meningkat").replace("Region", "Wilayah"))
    text = " ".join(doc[0].get_text().split())
    assert "Jualan meningkat in the north" in text and "Sales went up" not in text
    assert text.count("Wilayah") == 1 and "Region" not in text
    assert text.count("1,284") == 1 and "Sideways note" in text
    assert [link["uri"] for link in doc[0].get_links()] == ["mailto:me@example.com"]


def test_translation_keeps_its_look_and_place(report, tmp_path):
    before = {s["text"].strip(): s for s in spans(fitz.open(report)[0])}
    after = {s["text"].strip(): s for s in spans(translate(report, tmp_path, lambda html: html)[0])}
    assert after["urgent"]["flags"] & 16
    assert after["private"]["color"] == 0xC80000
    for text in ("Yearly report", "Orders", "North"):
        assert after[text]["origin"] == pytest.approx(before[text]["origin"], abs=1.5)
        assert after[text]["size"] == pytest.approx(before[text]["size"], abs=0.5)


def spans(page):
    return [s for b in page.get_text("dict")["blocks"] for line in b.get("lines", []) for s in line["spans"]]


def test_longer_text_stays_in_its_column(report, tmp_path):
    doc = translate(report, tmp_path, lambda html: html + " and then quite a bit more" if html == "Region" else html)
    words = doc[0].get_text("words")
    orders = next(w for w in words if w[4] == "Orders")
    assert max(w[2] for w in words if abs(w[3] - orders[3]) < 6 and w[0] < orders[0]) <= orders[0]


@pytest.mark.parametrize(
    "target, sample",
    [
        ("ms", "Selamat pagi"),
        ("zh", "早上好"),
        ("ja", "おはよう"),
        ("ko", "안녕하세요"),
        ("hi", "नमस्ते श्री"),
        ("ta", "வணக்கம் ஸ்ரீ"),
        ("ar", "السلام عليكم"),
    ],
)
def test_text_in_any_script_can_be_copied(report, tmp_path, target, sample):
    page = translate(report, tmp_path, lambda html: sample, target)[0]
    copied = "".join(char["c"] for b in page.get_text("rawdict")["blocks"] for l in b["lines"] for s in l["spans"] for char in s["chars"])
    # Joined letters can come back in the order they're drawn in, or as one character for two.
    copied = unicodedata.normalize("NFKC", copied)
    assert set(sample) <= set(copied)
    assert set(copied) <= set(sample) | set("1,284 me@example.com Sideways note")


def test_arabic_starts_on_the_right(report, tmp_path):
    page = translate(report, tmp_path, lambda html: "تقرير", "ar")[0]
    heading = max(spans(page), key=lambda span: span["size"])
    assert heading["bbox"][2] > page.rect.width - 90


@pytest.fixture
def scan(tmp_path):
    """A picture of a page, with the kind of text layer that recognition adds."""
    printed = fitz.open()
    page = printed.new_page()
    page.draw_rect(page.rect, color=None, fill=(0.9, 0.95, 1))
    page.insert_text((72, 100), "Results by region", fontsize=16, color=(0.1, 0.2, 0.6))
    doc = fitz.open()
    scanned = doc.new_page()
    scanned.insert_image(scanned.rect, pixmap=page.get_pixmap(dpi=150))
    x = 72
    for word in "Results by region".split():
        scanned.insert_text((x, 100), word, fontsize=16, render_mode=3)
        x += fitz.get_text_length(word + " ", fontsize=16)
    return save(doc, tmp_path)


def test_scanned_words_are_painted_over(scan, tmp_path):
    page = translate(scan, tmp_path, lambda html: "Hasil")[0]
    assert page.get_text().split() == ["Hasil"]
    picture = page.get_pixmap()
    # Where "region" stood there's only paper now, and it has the color of the paper around it.
    right = {picture.pixel(x, y) for x in range(150, 205) for y in range(86, 104)}
    paper = picture.pixel(400, 400)
    assert all(abs(a - b) <= 6 for color in right for a, b in zip(color, paper))
    ink = spans(page)[0]["color"]
    assert ink & 255 > 100 > ink >> 16  # Still blue


def test_pages_without_text_are_reported(tmp_path):
    doc = fitz.open()
    doc.new_page()
    with pytest.raises(ToolError, match="no text"):
        read(save(doc, tmp_path), tmp_path)


def test_scans_are_found_before_reading(scan, tmp_path):
    doc = fitz.open()
    page = doc.new_page()
    page.insert_image(page.rect, pixmap=fitz.open(scan)[0].get_pixmap())
    assert prepare("read-text", save(doc, tmp_path)) == [0]


def test_translations_have_to_match(report, tmp_path):
    with pytest.raises(ToolError, match="belong"):
        run("translate-pdf", report, tmp_path / "out.pdf", {"translations": json.dumps(["x"] * 99), "target": "ms"})


def test_the_server_does_not_offer_them(client, sample_pdf):
    for tool in ("read-text", "translate-pdf"):
        assert client.post(f"/api/tools/{tool}", files={"file": sample_pdf.read_bytes()}).status_code == 404
