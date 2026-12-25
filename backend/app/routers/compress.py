import math
import shutil
import subprocess
from pathlib import Path

import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf

router = APIRouter()

# (image DPI target, JPEG quality) per level
LEVELS = {
    "extreme": (72, 40),
    "recommended": (120, 65),
    "low": (200, 85),
}


GHOSTSCRIPT_TIMEOUT_SECONDS = 120


def compress_with_ghostscript(src: str, out: str, level: str) -> bool:
    if not shutil.which("gs"):
        return False
    setting = {
        "extreme": "/screen",
        "recommended": "/ebook",
        "low": "/printer",
    }.get(level, "/ebook")
    try:
        result = subprocess.run(
            [
                "gs", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.4",
                f"-dPDFSETTINGS={setting}", "-dNOPAUSE", "-dBATCH", "-dQUIET",
                f"-sOutputFile={out}", src,
            ],
            capture_output=True,
            timeout=GHOSTSCRIPT_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        return False
    return result.returncode == 0


def recompress_image(doc: fitz.Document, xref: int, shown_width: float, dpi_target: int, jpeg_quality: int) -> None:
    """Swap one image for a smaller JPEG, in place, when that actually saves
    space. `shown_width` is the widest it appears on any page, in points."""
    # Stencil masks and colour-key masks depend on exact sample values, which
    # JPEG doesn't preserve.
    if doc.xref_get_key(xref, "ImageMask")[1] == "true" or doc.xref_get_key(xref, "Mask")[0] == "array":
        return
    try:
        pix = fitz.Pixmap(doc, xref)
    except Exception:
        return
    if pix.colorspace is None:
        return
    if pix.colorspace.name not in ("DeviceRGB", "DeviceGray"):
        pix = fitz.Pixmap(fitz.csRGB, pix)
    if pix.alpha:
        pix = fitz.Pixmap(pix, 0)
    scale = dpi_target * shown_width / 72 / pix.width
    if scale < 0.9:
        pix = fitz.Pixmap(pix, max(1, int(pix.width * scale)), max(1, int(pix.height * scale)), None)

    jpeg = pix.tobytes("jpeg", jpg_quality=jpeg_quality)
    if len(jpeg) >= len(doc.xref_stream_raw(xref)):
        return
    doc.update_stream(xref, jpeg, compress=False)
    # update_stream only replaces the bytes. The dictionary has to describe
    # them too, or viewers decode the JPEG data as raw pixels and show noise.
    # A separate SMask (transparency) stays valid at its own resolution.
    for key, value in {
        "Filter": "/DCTDecode",
        "DecodeParms": "null",
        "Decode": "null",
        "ColorSpace": "/DeviceGray" if pix.n == 1 else "/DeviceRGB",
        "BitsPerComponent": "8",
        "Width": str(pix.width),
        "Height": str(pix.height),
    }.items():
        doc.xref_set_key(xref, key, value)


def shown_widths(doc: fitz.Document) -> dict[int, float]:
    """Each image's xref and the widest it's shown, in points."""
    widths: dict[int, float] = {}
    for page in doc:
        for info in page.get_image_info(xrefs=True):
            a, b, *_ = info["transform"]  # The bbox would be wrong for turned images.
            widths[info["xref"]] = max(widths.get(info["xref"], 0), math.hypot(a, b))
    widths.pop(0, None)  # Inline images have no xref.
    return widths


def shrink_images(src: str, out: str, dpi: int, quality: int) -> None:
    with fitz.open(src) as doc:
        for xref, width in shown_widths(doc).items():
            recompress_image(doc, xref, width, dpi, quality)
        doc.save(out, garbage=4, deflate=True, clean=True, use_objstms=True)


def compress_to_level(src: Path, out: Path, level: str) -> None:
    """Run both methods and keep the smaller file: Ghostscript wins on bloated
    fonts and drawings, shrinking the images on photos."""
    attempts = [src]
    ghostscript, shrunk = src.with_name("ghostscript.pdf"), src.with_name("shrunk.pdf")
    if not has_form_fields(src) and compress_with_ghostscript(str(src), str(ghostscript), level):
        attempts.append(ghostscript)
    shrink_images(str(src), str(shrunk), *LEVELS[level])
    attempts.append(shrunk)
    # `src` comes first, so it's also what you get when nothing beats it.
    shutil.copyfile(min(attempts, key=lambda path: path.stat().st_size), out)


def has_form_fields(src: Path) -> bool:
    """Ghostscript turns fillable fields into plain page content."""
    with fitz.open(str(src)) as doc:
        return bool(doc.is_form_pdf)


# (dpi, jpeg quality), best quality first, searched for a "custom size" target.
TARGET_SIZE_STEPS = [
    (300, 92), (300, 85), (250, 80), (220, 78), (200, 75), (175, 72), (150, 70), (135, 65),
    (120, 60), (110, 55), (100, 50), (90, 40), (80, 35), (72, 30), (72, 20), (50, 12),
]  # fmt: skip


def compress_to_target(src: Path, out: Path, target_bytes: int) -> None:
    """The best quality that fits under target_bytes, or the smallest possible
    file when nothing does. Halving the list each time keeps it to a few tries."""
    if src.stat().st_size <= target_bytes:
        shutil.copyfile(src, out)
        return
    low, high = 0, len(TARGET_SIZE_STEPS) - 1
    while low < high:
        middle = (low + high) // 2
        shrink_images(str(src), str(out), *TARGET_SIZE_STEPS[middle])
        if out.stat().st_size <= target_bytes:
            high = middle
        else:
            low = middle + 1
    shrink_images(str(src), str(out), *TARGET_SIZE_STEPS[low])


@router.post("/compress-pdf")
def compress_pdf(
    file: UploadFile = File(...),
    level: str = Form("recommended"),
    target_size_kb: int | None = Form(None),
):
    require_pdf(file.filename)
    if level != "custom" and level not in LEVELS:
        raise HTTPException(400, "level must be one of: extreme, recommended, low, custom")
    if level == "custom" and (not target_size_kb or target_size_kb <= 0):
        raise HTTPException(400, "target_size_kb must be a positive number for custom compression")

    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    out_path = job_dir / "compressed.pdf"
    save_pdf(file, src)

    with cleaned_up_on_failure(job_dir, "compress PDF"):
        if level == "custom":
            compress_to_target(src, out_path, target_size_kb * 1024)
        else:
            compress_to_level(src, out_path, level)

    # Re-encoding an already-compact PDF can make it bigger. Hand back the
    # original in that case instead of a "compressed" file that grew.
    original_size = src.stat().st_size
    if out_path.stat().st_size >= original_size:
        shutil.copyfile(src, out_path)
    compressed_size = out_path.stat().st_size
    reduction_pct = round((1 - compressed_size / original_size) * 100, 1) if original_size else 0

    headers = {
        "X-Original-Size": str(original_size),
        "X-Compressed-Size": str(compressed_size),
        "X-Reduction-Percent": str(reduction_pct),
    }
    if level == "custom":
        headers["X-Target-Met"] = "true" if compressed_size <= target_size_kb * 1024 else "false"

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="compressed.pdf",
        headers=headers,
        background=BackgroundTask(delete_job_dir, job_dir),
    )
