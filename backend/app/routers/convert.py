from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..office import convert_with_libreoffice
from ..storage import delete_job_dir, new_job_dir
from ..utils import require_extension, save_upload

router = APIRouter()

ONE_PAGE_PER_SHEET = 'calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}'

MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}


def _run_office_conversion(
    file: UploadFile, accept_exts: tuple[str, ...], target_ext: str, out_filename: str, options: str = ""
):
    require_extension(file.filename, accept_exts)
    job_dir = new_job_dir()
    # preserve the uploaded file's real extension so LibreOffice picks the right import filter
    ext = file.filename.rsplit(".", 1)[-1].lower()
    src = job_dir / f"in.{ext}"
    save_upload(file, src)

    try:
        out_path = convert_with_libreoffice(src, target_ext, job_dir, options)
    except HTTPException:
        delete_job_dir(job_dir)
        raise

    return FileResponse(
        out_path,
        media_type=MEDIA_TYPES.get(target_ext, "application/octet-stream"),
        filename=out_filename,
        background=BackgroundTask(delete_job_dir, job_dir),
    )


@router.post("/word-to-pdf")
def word_to_pdf(file: UploadFile = File(...)):
    return _run_office_conversion(file, ("docx", "doc", "odt", "rtf", "txt"), "pdf", "converted.pdf")


@router.post("/excel-to-pdf")
def excel_to_pdf(file: UploadFile = File(...), layout: str = Form("printed")):
    if layout not in ("printed", "one-page"):
        raise HTTPException(400, "layout must be printed or one-page")
    options = ONE_PAGE_PER_SHEET if layout == "one-page" else ""
    return _run_office_conversion(file, ("xlsx", "xls", "ods", "csv"), "pdf", "converted.pdf", options)


@router.post("/powerpoint-to-pdf")
def powerpoint_to_pdf(file: UploadFile = File(...)):
    return _run_office_conversion(file, ("pptx", "ppt", "odp"), "pdf", "converted.pdf")
