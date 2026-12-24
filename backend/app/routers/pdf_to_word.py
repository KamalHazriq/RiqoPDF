import io
import logging
import re
from pathlib import Path

import fitz  # PyMuPDF
from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt
from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from pdf2docx import Converter
from starlette.background import BackgroundTask

from ..fonts import office_font
from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..structure import SYMBOL_BULLETS, Picture, Table, document_pages
from ..text_layer import read_scans
from ..utils import require_pdf, save_pdf

router = APIRouter()

logging.getLogger("pdf2docx").setLevel(logging.ERROR)

# pdf2docx skips a page it can't handle and still reports success, so check
# that the text made it across.
MIN_TEXT_KEPT = 0.95
WHITESPACE = re.compile(r"\s")


def _letters(text: str) -> int:
    return len(WHITESPACE.sub("", text))


def _word_text(document) -> str:
    return "".join(node.text or "" for node in document.element.body.iter(qn("w:t")))


def _convert_layout(src: Path, out: Path) -> bool:
    """Rebuild the page layout. False when that lost text or failed."""
    with fitz.open(str(src)) as doc:
        expected = sum(_letters(page.get_text()) for page in doc)
    converter = Converter(str(src))
    try:
        converter.convert(str(out))
    except Exception:
        return False
    finally:
        converter.close()

    document = Document(str(out))
    if _letters(_word_text(document)) < expected * MIN_TEXT_KEPT:
        return False
    for node in document.element.body.iter(qn("w:t")):
        # Bullets drawn with a symbol font show as empty boxes without it.
        if node.text and any("\ue000" <= char <= "\uf8ff" for char in node.text) and len(node.text.strip()) == 1:
            node.text = SYMBOL_BULLETS.get(node.text.strip(), "•")
    for fonts in document.element.body.iter(qn("w:rFonts")):
        for key, value in list(fonts.attrib.items()):
            fonts.set(key, office_font(value))
    for height in document.element.body.iter(qn("w:trHeight")):
        # A fixed row height hides whatever wraps when the reader's font is wider.
        height.set(qn("w:hRule"), "atLeast")
    document.save(str(out))
    return True


def _convert_structure(src: Path, out: Path, scanned: bool = False) -> None:
    """Plainer result, from the document's structure instead of its layout."""
    document = Document()
    for number, elements in enumerate(document_pages(str(src), scanned=scanned)):
        if number:
            document.add_page_break()
        for element in elements:
            if isinstance(element, Table):
                table = document.add_table(rows=0, cols=len(element.rows[0]), style="Table Grid")
                for row in element.rows:
                    for cell, text in zip(table.add_row().cells, row):
                        cell.text = text
                document.add_paragraph()
            elif isinstance(element, Picture):
                document.add_picture(io.BytesIO(element.data), width=Pt(min(element.width, 432)))
            else:
                if element.level:
                    paragraph = document.add_heading(level=element.level)
                elif element.marker:
                    numbered = element.marker[0].isdigit()
                    paragraph = document.add_paragraph(style="List Number" if numbered else "List Bullet")
                else:
                    paragraph = document.add_paragraph()
                for run in element.runs:
                    added = paragraph.add_run(run.text)
                    added.bold, added.italic = run.bold or None, run.italic or None
    document.save(str(out))


def write_word(src: Path, out: Path) -> None:
    if not _convert_layout(src, out):
        _convert_structure(src, out)


@router.post("/pdf-to-word")
def pdf_to_word(file: UploadFile = File(...), language: str = Form("eng")):
    require_pdf(file.filename)
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)
    out_path = job_dir / "converted.docx"

    with cleaned_up_on_failure(job_dir, "convert PDF to Word"):
        readable, scanned = read_scans(src, language)
        if scanned:
            # The recognised text is invisible, on top of the scan. Rebuilding
            # the layout would give pictures of pages, not editable text.
            _convert_structure(readable, out_path, scanned=True)
        else:
            write_word(src, out_path)

    return FileResponse(
        out_path,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename="converted.docx",
        headers={"X-Scanned-Pages": str(scanned)},
        background=BackgroundTask(delete_job_dir, job_dir),
    )
