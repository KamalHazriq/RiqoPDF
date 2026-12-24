import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..utils import save_upload

router = APIRouter()

ALLOWED_EXT = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff")
PAGE_SIZES = {"a4": (595.0, 842.0), "letter": (612.0, 792.0)}
MARGINS = {"none": 0, "small": 20, "big": 40}
ORIENTATION_TAG = 0x0112


@router.post("/jpg-to-pdf")
def jpg_to_pdf(
    files: list[UploadFile] = File(...),
    page_size: str = Form("fit"),  # fit | a4 | letter
    orientation: str = Form("auto"),  # auto | portrait | landscape
    margin: str = Form("none"),  # none | small | big
):
    if not files:
        raise HTTPException(400, "Upload at least one image")
    for f in files:
        if not f.filename or not f.filename.lower().endswith(ALLOWED_EXT):
            raise HTTPException(400, f"Only {', '.join(ALLOWED_EXT)} files are accepted")
    if page_size != "fit" and page_size not in PAGE_SIZES or margin not in MARGINS:
        raise HTTPException(400, "Unknown page size or margin")
    if orientation not in ("auto", "portrait", "landscape"):
        raise HTTPException(400, "orientation must be auto, portrait or landscape")

    job_dir = new_job_dir()
    out_path = job_dir / "converted.pdf"
    with cleaned_up_on_failure(job_dir, "convert images to PDF"), fitz.open() as doc:
        for i, upload in enumerate(files):
            path = job_dir / f"in_{i}"
            save_upload(upload, path)
            with Image.open(path) as image:
                keep = image.format == "JPEG" and image.mode in ("RGB", "L")
                if not keep or image.getexif().get(ORIENTATION_TAG, 1) != 1:
                    # Phones store photos sideways with a note saying how to
                    # turn them, which PDF viewers ignore.
                    upright = ImageOps.exif_transpose(image)
                    lossless = image.format != "JPEG"
                    upright = upright.convert("RGBA" if lossless and upright.has_transparency_data else "RGB")
                    path = path.with_suffix(".png" if lossless else ".jpg")
                    upright.save(path, **({} if lossless else {"quality": 95}))
                    width, height = upright.size
                else:
                    width, height = image.size

            edge = MARGINS[margin]
            if page_size == "fit":
                page_width, page_height = width + 2 * edge, height + 2 * edge
            else:
                page_width, page_height = PAGE_SIZES[page_size]
                if orientation == "landscape" or orientation == "auto" and width > height:
                    page_width, page_height = page_height, page_width
            page = doc.new_page(width=page_width, height=page_height)
            page.insert_image(page.rect + (edge, edge, -edge, -edge), filename=str(path), keep_proportion=True)
        doc.save(out_path, garbage=3, deflate=True)

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="converted.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
