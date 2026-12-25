from pathlib import Path

import pymupdf as fitz
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image
from starlette.background import BackgroundTask

from ..storage import delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf, save_upload

router = APIRouter()

MARGIN = 36  # points


def _anchor_rect(page_rect: fitz.Rect, box_w: float, box_h: float, position: str) -> fitz.Rect:
    x0, y0, x1, y1 = page_rect
    positions = {
        "center": ((x1 - box_w) / 2, (y1 - box_h) / 2),
        "top-left": (x0 + MARGIN, y0 + MARGIN),
        "top-right": (x1 - box_w - MARGIN, y0 + MARGIN),
        "bottom-left": (x0 + MARGIN, y1 - box_h - MARGIN),
        "bottom-right": (x1 - box_w - MARGIN, y1 - box_h - MARGIN),
    }
    x, y = positions.get(position, positions["center"])
    return fitz.Rect(x, y, x + box_w, y + box_h)


def _fade_image(src: Path, out: Path, opacity: float) -> None:
    """Bake the opacity into the image; PyMuPDF's insert_image ignores `alpha`."""
    with Image.open(src) as img:
        rgba = img.convert("RGBA")
    rgba.putalpha(rgba.getchannel("A").point(lambda a: round(a * opacity)))
    rgba.save(out)


def _insert_text(page: fitz.Page, box: fitz.Rect, text: str, fontsize: float, rotation: int, opacity: float) -> None:
    """Shrink the text until it fits: insert_textbox draws nothing at all, and
    raises nothing, when it doesn't."""
    while page.insert_textbox(
        box, text, fontsize=fontsize, color=(0.5, 0.5, 0.5), rotate=rotation, align=1, fill_opacity=opacity
    ) < 0:
        fontsize -= 1
        if fontsize < 4:
            raise HTTPException(400, "That watermark text is too long to fit. Try something shorter.")


@router.post("/watermark")
def watermark_pdf(
    file: UploadFile = File(...),
    watermark_type: str = Form("text"),  # "text" | "image"
    text: str = Form(""),
    image: UploadFile | None = File(None),
    position: str = Form("center"),
    opacity: float = Form(0.4),
    rotation: int = Form(0),
    tile: bool = Form(False),
):
    require_pdf(file.filename)
    if watermark_type == "text" and not text.strip():
        raise HTTPException(400, "Provide watermark text")
    if watermark_type == "image" and image is None:
        raise HTTPException(400, "Upload a watermark image")
    if not 0 < opacity <= 1:
        raise HTTPException(400, "opacity must be between 0 and 1")
    if rotation % 90 != 0:
        raise HTTPException(400, "rotation must be a multiple of 90")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    try:
        doc = fitz.open(str(src))

        img_path = None
        if watermark_type == "image" and image is not None:
            img_path = job_dir / "watermark_img"
            save_upload(image, img_path)
            faded_path = job_dir / "watermark_faded.png"
            _fade_image(img_path, faded_path, opacity)

        for page in doc:
            rect = page.rect
            if watermark_type == "text":
                if tile:
                    box_w, box_h = 220, 80
                    for gx in range(0, int(rect.width), int(box_w)):
                        for gy in range(0, int(rect.height), int(box_h)):
                            box = fitz.Rect(gx, gy, gx + box_w, gy + box_h)
                            _insert_text(page, box, text, 20, rotation, opacity)
                else:
                    box_w, box_h = min(rect.width - 2 * MARGIN, 320), 80
                    if rotation % 180:
                        box_w, box_h = box_h, min(rect.height - 2 * MARGIN, 320)
                    box = _anchor_rect(rect, box_w, box_h, position)
                    _insert_text(page, box, text, 28, rotation, opacity)
            else:
                img_w, img_h = rect.width * 0.3, rect.height * 0.3
                box = _anchor_rect(rect, img_w, img_h, position)
                page.insert_image(box, filename=str(faded_path), rotate=rotation, keep_proportion=True)

        out_path = job_dir / "watermarked.pdf"
        doc.save(out_path)
        doc.close()
    except HTTPException:
        delete_job_dir(job_dir)
        raise
    except Exception as exc:
        delete_job_dir(job_dir)
        raise HTTPException(400, f"Could not add watermark: {exc}") from exc

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="watermarked.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
