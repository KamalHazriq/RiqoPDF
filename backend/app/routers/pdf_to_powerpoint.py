import io
from pathlib import Path

import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_AUTO_SIZE, PP_ALIGN
from pptx.util import Pt
from starlette.background import BackgroundTask

from ..fonts import office_font
from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..structure import BOLD, ITALIC, SYMBOL_BULLETS, extract_picture, join_lines
from ..text_layer import read_scans
from ..utils import require_pdf, save_pdf

router = APIRouter()

BACKGROUND_DPI = 150


def _spans(line: dict) -> list[dict]:
    spans = []
    for span in line["spans"]:
        text = "".join(SYMBOL_BULLETS.get(c, "•" if "\ue000" <= c <= "\uf8ff" else c) for c in span["text"])
        text = "".join(c for c in text if c.isprintable())
        if text:
            spans.append({**span, "text": text})
    return spans


def _text_groups(page: fitz.Page) -> list[list[dict]]:
    """Lines that belong in one text box: a paragraph stays together, but
    things side by side (table cells, a bullet and its text) stay apart."""
    groups: list[list[dict]] = []
    for block in page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)["blocks"]:
        lines = [{"box": fitz.Rect(line["bbox"]), "spans": spans} for line in block.get("lines", [])
                 if line["dir"] == (1.0, 0.0) and (spans := _spans(line)) and "".join(s["text"] for s in spans).strip()]
        shares_row = {
            id(a) for a in lines for b in lines
            if a is not b and min(a["box"].y1, b["box"].y1) - max(a["box"].y0, b["box"].y0) > a["box"].height * 0.5
        }
        current: list[dict] = []
        for line in lines:
            joins = (
                current
                and id(line) not in shares_row
                and id(current[-1]) not in shares_row
                and abs(line["spans"][0]["size"] - current[-1]["spans"][0]["size"]) < 1
            )
            if joins:
                current.append(line)
            else:
                current = [line]
                groups.append(current)
    return groups


def _alignment(lines: list[dict]):
    if len(lines) < 2:
        return PP_ALIGN.LEFT
    boxes = [line["box"] for line in lines]
    spread = lambda values: max(values) - min(values)  # noqa: E731
    if spread([box.x0 for box in boxes]) < 3:
        return PP_ALIGN.LEFT
    if spread([box.x0 + box.x1 for box in boxes]) < 6:
        return PP_ALIGN.CENTER
    return PP_ALIGN.RIGHT if spread([box.x1 for box in boxes]) < 3 else PP_ALIGN.LEFT


def _add_text(slide, lines: list[dict], place) -> None:
    area = fitz.Rect(lines[0]["box"])
    for line in lines[1:]:
        area |= line["box"]
    x, y, scale = place(area.x0, area.y0)
    box = slide.shapes.add_textbox(x, y, Pt(area.width * scale + 1), Pt(area.height * scale))
    frame = box.text_frame
    frame.word_wrap = len(lines) > 1
    frame.auto_size = MSO_AUTO_SIZE.NONE
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    paragraph = frame.paragraphs[0]
    paragraph.alignment = _alignment(lines)
    if len(lines) > 1:
        paragraph.line_spacing = Pt((lines[-1]["box"].y0 - lines[0]["box"].y0) / (len(lines) - 1) * scale)

    for number, line in enumerate(lines):
        for position, span in enumerate(line["spans"]):
            text = span["text"]
            if number and not position:
                before = paragraph.runs[-1]
                before.text = before.text.rstrip()
                # Reflow the paragraph: a line break in a PDF is only where the page ran out.
                text = join_lines(before.text[-1:] or "x", text)[1:] if before.text else text.lstrip()
            run = paragraph.add_run()
            run.text = text
            run.font.name = office_font(span["font"])
            run.font.size = Pt(max(round(span["size"] * scale * 2) / 2, 1))
            run.font.bold = bool(span["flags"] & BOLD)
            run.font.italic = bool(span["flags"] & ITALIC)
            color = span["color"]
            run.font.color.rgb = RGBColor((color >> 16) & 255, (color >> 8) & 255, color & 255)


def _background(page: fitz.Page) -> bytes | None:
    """The page's lines, shading and vector art as a picture, without the text
    and photos, which go on top as things you can edit."""
    vertical_text = any(line["dir"] != (1.0, 0.0) for block in page.get_text("dict")["blocks"]
                        for line in block.get("lines", []))
    if not page.get_drawings() and not vertical_text:
        return None
    with fitz.open() as copy:
        copy.insert_pdf(page.parent, from_page=page.number, to_page=page.number)
        art = copy[0]
        for block in art.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                if line["dir"] == (1.0, 0.0):
                    # Shrunk, so neighbouring slanted text isn't caught as well.
                    art.add_redact_annot(fitz.Rect(line["bbox"]) + (0, 1, 0, -1), fill=False, cross_out=False)
        art.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_NONE)
        for info in art.get_image_info(xrefs=True):
            if info["xref"]:
                art.delete_image(info["xref"])
        return art.get_pixmap(dpi=BACKGROUND_DPI).tobytes("png")


def write_slides(src: Path, out: Path, scanned: bool = False) -> None:
    deck = Presentation()
    with fitz.open(str(src)) as doc:
        for page in doc:
            if page.rotation:
                page.remove_rotation()
        size = doc[0].rect
        deck.slide_width, deck.slide_height = Pt(size.width), Pt(size.height)

        for page in doc:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
            # A deck has one slide size, so pages of another size are scaled to fit.
            scale = min(size.width / page.rect.width, size.height / page.rect.height)
            left = (size.width - page.rect.width * scale) / 2
            top = (size.height - page.rect.height * scale) / 2

            def place(x: float, y: float, page=page, scale=scale, left=left, top=top):
                return Pt(left + (x - page.rect.x0) * scale), Pt(top + (y - page.rect.y0) * scale), scale

            def add_picture(data: bytes, box: fitz.Rect, place=place):
                x, y, scale = place(box.x0, box.y0)
                slide.shapes.add_picture(io.BytesIO(data), x, y, Pt(box.width * scale), Pt(box.height * scale))

            if background := _background(page):
                add_picture(background, page.rect)
            for info in page.get_image_info(xrefs=True):
                box = fitz.Rect(info["bbox"])
                if scanned and box.get_area() > 0.5 * page.rect.get_area():
                    continue  # The text below was read from this picture.
                if info["xref"] and not box.is_empty and (picture := extract_picture(doc, info["xref"])):
                    add_picture(picture[0], box)
            for lines in _text_groups(page):
                _add_text(slide, lines, place)
    deck.save(str(out))


@router.post("/pdf-to-powerpoint")
def pdf_to_powerpoint(file: UploadFile = File(...), language: str = Form("eng")):
    """One slide per page, with paragraphs as editable text boxes and photos as
    separate pictures, over the page's own lines and shading."""
    require_pdf(file.filename)
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)
    out_path = job_dir / "converted.pptx"

    with cleaned_up_on_failure(job_dir, "convert PDF to PowerPoint"):
        src, scanned = read_scans(src, language)
        write_slides(src, out_path, scanned=bool(scanned))

    return FileResponse(
        out_path,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        filename="converted.pptx",
        headers={"X-Scanned-Pages": str(scanned)},
        background=BackgroundTask(delete_job_dir, job_dir),
    )
