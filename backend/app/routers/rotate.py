from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pypdf import PdfReader, PdfWriter
from starlette.background import BackgroundTask

from ..engine.pages import parse_page_indices
from ..storage import delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf

router = APIRouter()


@router.post("/rotate-pdf")
def rotate_pdf(
    file: UploadFile = File(...),
    degrees: int = Form(90),
    pages: str = Form(""),  # empty = all pages, e.g. '1,3,5-7' = selected pages
):
    require_pdf(file.filename)
    if degrees % 90 != 0:
        raise HTTPException(400, "degrees must be a multiple of 90")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    try:
        reader = PdfReader(str(src))
        page_count = len(reader.pages)
        target_indices = set(parse_page_indices(pages, page_count)) if pages else set(range(page_count))

        # Clone the whole document rather than copying pages across, so form
        # fields, bookmarks and metadata survive.
        writer = PdfWriter(clone_from=reader)
        for i in target_indices:
            writer.pages[i].rotate(degrees)

        out_path = job_dir / "rotated.pdf"
        with open(out_path, "wb") as f:
            writer.write(f)
    except HTTPException:
        delete_job_dir(job_dir)
        raise
    except Exception as exc:
        delete_job_dir(job_dir)
        raise HTTPException(400, f"Could not rotate PDF: {exc}") from exc

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="rotated.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
