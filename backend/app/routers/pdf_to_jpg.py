import zipfile
from pathlib import Path

import pymupdf as fitz
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..engine.pages import parse_page_indices
from ..engine.structure import extract_picture
from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf

router = APIRouter()

MEDIA_TYPES = {".jpg": "image/jpeg", ".png": "image/png"}
JPEG_QUALITY = 92
MIN_PICTURE_SIDE = 16  # Skips spacers and rule lines.


def _render_pages(doc: fitz.Document, targets: list[int], dpi: int, image_format: str, job_dir: Path) -> list[Path]:
    paths = []
    for index in targets:
        pix = doc[index].get_pixmap(dpi=dpi)
        path = job_dir / f"page_{index + 1}.{image_format}"
        if image_format == "png":
            pix.save(str(path))
        else:
            pix.save(str(path), jpg_quality=JPEG_QUALITY)
        paths.append(path)
    return paths


def _extract_images(doc: fitz.Document, targets: list[int], job_dir: Path) -> list[Path]:
    """The pictures inside the PDF, at their original quality."""
    paths: list[Path] = []
    seen = set()
    for index in targets:
        for xref, smask, width, height, *_ in doc[index].get_images(full=True):
            if xref in seen or min(width, height) < MIN_PICTURE_SIDE:
                continue
            seen.add(xref)
            if picture := extract_picture(doc, xref):
                data, kind = picture
                path = job_dir / f"image_{len(paths) + 1}.{'jpg' if kind == 'jpeg' else 'png'}"
                path.write_bytes(data)
                paths.append(path)
    return paths


@router.post("/pdf-to-jpg")
def pdf_to_jpg(
    file: UploadFile = File(...),
    dpi: int = Form(150),
    image_format: str = Form("jpg"),  # jpg | png
    mode: str = Form("pages"),  # pages: a picture of each page | images: the pictures inside
    pages: str = Form(""),  # empty = all
):
    require_pdf(file.filename)
    if not 36 <= dpi <= 600:
        raise HTTPException(400, "dpi must be between 36 and 600")
    if image_format not in ("jpg", "png") or mode not in ("pages", "images"):
        raise HTTPException(400, "Unknown image format or mode")
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    with cleaned_up_on_failure(job_dir, "convert PDF to images"), fitz.open(str(src)) as doc:
        targets = parse_page_indices(pages, doc.page_count) if pages.strip() else list(range(doc.page_count))
        if mode == "images":
            image_paths = _extract_images(doc, targets, job_dir)
            if not image_paths:
                raise HTTPException(404, "There are no pictures inside this PDF. Try saving its pages as images instead.")
        else:
            image_paths = _render_pages(doc, targets, dpi, image_format, job_dir)

        if len(image_paths) == 1:
            out_path = image_paths[0]
            media_type, filename = MEDIA_TYPES[out_path.suffix], out_path.name
        else:
            media_type, filename = "application/zip", "pages.zip" if mode == "pages" else "images.zip"
            out_path = job_dir / filename
            # Stored, not deflated: these formats are compressed already.
            with zipfile.ZipFile(out_path, "w") as archive:
                for path in image_paths:
                    archive.write(path, arcname=path.name)

    return FileResponse(
        out_path,
        media_type=media_type,
        filename=filename,
        background=BackgroundTask(delete_job_dir, job_dir),
    )
