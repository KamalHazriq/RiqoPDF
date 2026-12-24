import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..redaction import RedactionIncomplete, redact_text
from ..storage import delete_job_dir, new_job_dir
from ..utils import parse_page_indices, require_pdf, save_pdf

router = APIRouter()


@router.post("/redact-pdf")
def redact_pdf(
    file: UploadFile = File(...),
    search_text: str = Form(...),
    pages: str = Form(""),  # empty = search every page
):
    require_pdf(file.filename)
    if not search_text.strip():
        raise HTTPException(400, "Provide the text to redact")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    try:
        with fitz.open(str(src)) as doc:
            page_count = doc.page_count
        targets = set(parse_page_indices(pages, page_count)) if pages else set(range(page_count))

        out_path = job_dir / "redacted.pdf"
        match_count, attachment_count = redact_text(src, out_path, search_text, targets)
        if match_count == 0:
            raise HTTPException(404, f'No matches found for "{search_text}"')
    except RedactionIncomplete as exc:
        delete_job_dir(job_dir)
        raise HTTPException(
            422,
            f'Some copies of "{search_text}" couldn\'t be removed, so no file was produced. '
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
