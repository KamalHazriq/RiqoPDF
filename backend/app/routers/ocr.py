from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..text_layer import add_text_layer, parse_languages
from ..utils import require_pdf, save_pdf

router = APIRouter()


@router.post("/ocr-pdf")
def ocr_pdf(
    file: UploadFile = File(...),
    language: str = Form("eng"),  # one or more, e.g. "eng" or "eng+msa"
    straighten: bool = Form(False),
):
    """Runs Tesseract (via ocrmypdf) over a scanned/image PDF and embeds an
    invisible, searchable text layer — CPU-only, no GPU dependency, so it
    stays deployable on Render's free tier."""
    require_pdf(file.filename)
    languages = parse_languages(language)

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    out_path = job_dir / "searchable.pdf"
    save_pdf(file, src)

    with cleaned_up_on_failure(job_dir, "OCR this PDF"):
        add_text_layer(src, out_path, languages, straighten)

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="searchable.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
