import json

import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError
from starlette.background import BackgroundTask

from ..redaction import Area, RedactionIncomplete, redact
from ..storage import delete_job_dir, new_job_dir
from ..utils import parse_page_indices, require_pdf, save_pdf

router = APIRouter()

MAX_TERMS = 100
MAX_AREAS = 500


class AreaSpec(BaseModel):
    page: int = Field(ge=1)
    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)
    width: float = Field(gt=0, le=100)
    height: float = Field(gt=0, le=100)


def _parse_areas(payload: str) -> list[Area]:
    try:
        specs = [AreaSpec(**entry) for entry in json.loads(payload)] if payload else []
    except (ValueError, TypeError, ValidationError) as exc:
        raise HTTPException(400, "The marked areas couldn't be read. Mark them again and retry.") from exc
    if len(specs) > MAX_AREAS:
        raise HTTPException(400, f"Mark up to {MAX_AREAS} areas at a time")
    return [Area(spec.page - 1, spec.x, spec.y, spec.width, spec.height) for spec in specs]


@router.post("/redact-pdf")
def redact_pdf(
    file: UploadFile = File(...),
    search_text: str = Form(""),  # one per line
    pages: str = Form(""),  # where to search; empty = every page
    areas: str = Form(""),  # JSON list of {page, x, y, width, height}, in percent of the page
):
    require_pdf(file.filename)
    terms = list(dict.fromkeys(term.strip() for term in search_text.splitlines() if term.strip()))
    marked = _parse_areas(areas)
    if not terms and not marked:
        raise HTTPException(400, "Provide the text to redact, or mark an area")
    if len(terms) > MAX_TERMS:
        raise HTTPException(400, f"Search for up to {MAX_TERMS} pieces of text at a time")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    try:
        with fitz.open(str(src)) as doc:
            page_count = doc.page_count
        targets = set(parse_page_indices(pages, page_count)) if pages else set(range(page_count))

        if any(area.page >= page_count for area in marked):
            raise HTTPException(400, f"A marked area is on a page this PDF doesn't have (1-{page_count})")

        out_path = job_dir / "redacted.pdf"
        match_count, attachment_count = redact(src, out_path, terms, targets, marked)
        if match_count == 0:
            wanted = ", ".join(f'"{term}"' for term in terms[:3]) + (" and others" if len(terms) > 3 else "")
            raise HTTPException(404, f"No matches found for {wanted}")
    except RedactionIncomplete as exc:
        delete_job_dir(job_dir)
        raise HTTPException(
            422,
            "Some of what you marked couldn't be removed, so no file was produced. "
            "Don't share the original as if it were redacted.",
        ) from exc
    except HTTPException:
        delete_job_dir(job_dir)
        raise
    except Exception as exc:
        delete_job_dir(job_dir)
        raise HTTPException(400, f"Could not redact PDF: {exc}") from exc

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="redacted.pdf",
        headers={
            "X-Redaction-Count": str(match_count),
            "X-Unchecked-Attachments": str(attachment_count),
        },
        background=BackgroundTask(delete_job_dir, job_dir),
    )
