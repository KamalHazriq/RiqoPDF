import pymupdf as fitz
import ocrmypdf
import pikepdf
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf

router = APIRouter()

LEVELS = ("1", "2", "3")


@router.post("/pdf-to-pdfa")
def pdf_to_pdfa(file: UploadFile = File(...), level: str = Form("2")):
    """Archival PDF/A (level B): fonts embedded, colours defined, nothing that
    depends on another file or program."""
    require_pdf(file.filename)
    if level not in LEVELS:
        raise HTTPException(400, "level must be 1, 2 or 3")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    out_path = job_dir / "archive.pdf"
    save_pdf(file, src)

    with cleaned_up_on_failure(job_dir, "convert to PDF/A"):
        with fitz.open(str(src)) as doc:
            page_count = doc.page_count
        try:
            ocrmypdf.ocr(
                src,
                out_path,
                output_type=f"pdfa-{level}",
                tesseract_timeout=0,  # Only the PDF/A step; no text recognition.
                skip_text=True,
                optimize=0,
                progress_bar=False,
            )
        except ocrmypdf.exceptions.DigitalSignatureError as exc:
            raise HTTPException(
                400, "This PDF is digitally signed, and converting it would break the signature."
            ) from exc
        except ocrmypdf.exceptions.MissingDependencyError as exc:
            raise HTTPException(503, "PDF/A conversion isn't available: Ghostscript isn't installed on this server.") from exc
        # Ghostscript quietly writes an ordinary PDF when it hits something
        # PDF/A doesn't allow. Never hand that over as an archive copy.
        with pikepdf.open(out_path) as pdf, pdf.open_metadata() as metadata:
            if metadata.pdfa_status != f"{level}B" or len(pdf.pages) != page_count:
                raise HTTPException(
                    422, "This PDF uses something PDF/A doesn't allow, so it couldn't be converted. Try another level."
                )

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="archive.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
