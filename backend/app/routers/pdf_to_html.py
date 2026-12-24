import base64
from html import escape
from pathlib import Path

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..structure import Element, Picture, Run, Table, document_pages
from ..text_layer import read_scans
from ..utils import require_pdf, save_pdf

router = APIRouter()

PAGE = """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>
body {{ max-width: 46rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.6 system-ui, sans-serif; color: #1f2937; }}
h1, h2, h3, h4 {{ line-height: 1.25; }}
table {{ border-collapse: collapse; margin: 1rem 0; }}
th, td {{ border: 1px solid #d1d5db; padding: .35rem .6rem; text-align: left; vertical-align: top; }}
th {{ background: #f3f4f6; }}
img {{ max-width: 100%; height: auto; }}
</style>
</head>
<body>
{body}
</body>
</html>
"""


def _inline(runs: list[Run], plain: bool = False) -> str:
    parts = []
    for run in runs:
        text = escape(run.text)
        if run.italic:
            text = f"<em>{text}</em>"
        if run.bold and not plain:  # Headings are bold already.
            text = f"<strong>{text}</strong>"
        if run.link:
            text = f'<a href="{escape(run.link)}">{text}</a>'
        parts.append(text)
    return "".join(parts)


def _table(table: Table) -> str:
    head, *rows = table.rows
    lines = ["<table>", "<tr>" + "".join(f"<th>{escape(cell)}</th>" for cell in head) + "</tr>"]
    lines += ["<tr>" + "".join(f"<td>{escape(cell)}</td>" for cell in row) + "</tr>" for row in rows]
    return "\n".join([*lines, "</table>"])


def _picture(picture: Picture) -> str:
    data = base64.b64encode(picture.data).decode()
    # Points to CSS pixels, so it shows at the size it had on the page.
    width = round(picture.width * 96 / 72)
    return f'<p><img alt="" width="{width}" src="data:image/{picture.ext};base64,{data}"></p>'


def to_html(elements: list[Element]) -> str:
    lines: list[str] = []
    open_list = ""
    for element in elements:
        marker = getattr(element, "marker", "")
        wanted = "" if not marker else "ol" if marker[0].isdigit() else "ul"
        if open_list and wanted != open_list:
            lines.append(f"</{open_list}>")
        if wanted and wanted != open_list:
            start = f' start="{int(marker[:-1])}"' if wanted == "ol" and marker != "1." else ""
            lines.append(f"<{wanted}{start}>")
        open_list = wanted
        if isinstance(element, Table):
            lines.append(_table(element))
        elif isinstance(element, Picture):
            lines.append(_picture(element))
        else:
            tag = "li" if marker else f"h{element.level}" if element.level else "p"
            lines.append(f"<{tag}>{_inline(element.runs, plain=bool(element.level))}</{tag}>")
    if open_list:
        lines.append(f"</{open_list}>")
    return "\n".join(lines)


def write_html(src: Path, out: Path, title: str, scanned: bool = False) -> None:
    body = "\n".join(to_html(elements) for elements in document_pages(str(src), scanned=scanned))
    out.write_text(PAGE.format(title=escape(title), body=body), encoding="utf-8")


@router.post("/pdf-to-html")
def pdf_to_html(file: UploadFile = File(...), language: str = Form("eng")):
    """One self-contained page: headings, lists, tables and pictures."""
    require_pdf(file.filename)
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)
    out_path = job_dir / "converted.html"

    with cleaned_up_on_failure(job_dir, "convert PDF to HTML"):
        src, scanned = read_scans(src, language)
        write_html(src, out_path, Path(file.filename).stem, bool(scanned))

    return FileResponse(
        out_path,
        media_type="text/html",
        filename="converted.html",
        headers={"X-Scanned-Pages": str(scanned)},
        background=BackgroundTask(delete_job_dir, job_dir),
    )
