from pathlib import Path

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..structure import Table, Text, document_pages
from ..text_layer import read_scans
from ..typed_cells import typed_cell
from ..utils import require_pdf, save_pdf

router = APIRouter()

MAX_COLUMN_WIDTH = 60


def _write(cell: Cell, text: str) -> None:
    text = ILLEGAL_CHARACTERS_RE.sub("", text)
    value, cell.number_format = typed_cell(text)
    cell.value = value
    if isinstance(value, str):
        # Otherwise text starting with "=" becomes a live formula, and anyone
        # could plant one in a PDF.
        cell.data_type = "s"


def _fill_sheet(sheet: Worksheet, elements: list) -> None:
    widths: dict[int, int] = {}
    row = 1
    for element in elements:
        if isinstance(element, Table):
            for r, values in enumerate(element.rows):
                for column, text in enumerate(values, start=1):
                    if not text:
                        continue
                    cell = sheet.cell(row=row, column=column)
                    _write(cell, text)
                    if r == 0:
                        cell.font = Font(bold=True)
                    if len(text) > MAX_COLUMN_WIDTH:
                        cell.alignment = Alignment(wrap_text=True, vertical="top")
                    widths[column] = max(widths.get(column, 0), len(text))
                row += 1
            row += 1  # Keep tables apart, so Excel doesn't treat two as one.
        elif isinstance(element, Text):
            cell = sheet.cell(row=row, column=1)
            _write(cell, f"{element.marker} {element.text}".strip())
            if element.level:
                cell.font = Font(bold=True)
            row += 1
    for column, width in widths.items():
        sheet.column_dimensions[get_column_letter(column)].width = min(max(width + 2, 9), MAX_COLUMN_WIDTH)


def write_workbook(src: Path, out: Path, scanned: bool = False) -> None:
    """One sheet per page: tables as real cells, with the text around them."""
    book = Workbook()
    book.remove(book.active)
    for number, elements in enumerate(document_pages(str(src), pictures=False, scanned=scanned), start=1):
        _fill_sheet(book.create_sheet(title=f"Page {number}"), elements)
    book.save(out)


@router.post("/pdf-to-excel")
def pdf_to_excel(file: UploadFile = File(...), language: str = Form("eng")):
    require_pdf(file.filename)
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)
    out_path = job_dir / "converted.xlsx"

    with cleaned_up_on_failure(job_dir, "convert PDF to Excel"):
        src, scanned = read_scans(src, language)
        write_workbook(src, out_path, bool(scanned))

    return FileResponse(
        out_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename="converted.xlsx",
        headers={"X-Scanned-Pages": str(scanned)},
        background=BackgroundTask(delete_job_dir, job_dir),
    )
