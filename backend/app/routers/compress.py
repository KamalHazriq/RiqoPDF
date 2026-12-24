import shutil
import subprocess

import fitz  # PyMuPDF
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..storage import delete_job_dir, new_job_dir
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


def recompress_image(doc: fitz.Document, xref: int, dpi_target: int, jpeg_quality: int) -> None:
    """Swap one image for a smaller JPEG, in place, when that actually saves space."""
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
    scale = min(1.0, dpi_target / 150)
    if scale < 1.0:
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


def compress_with_pymupdf_params(src: str, out: str, dpi_target: int, jpeg_quality: int) -> None:
    doc = fitz.open(src)
    xrefs = {img[0] for page in doc for img in page.get_images(full=True)}
    for xref in xrefs:
        recompress_image(doc, xref, dpi_target, jpeg_quality)
    doc.save(out, garbage=4, deflate=True, clean=True)
    doc.close()


def compress_with_pymupdf(src: str, out: str, level: str) -> None:
    dpi_target, jpeg_quality = LEVELS.get(level, LEVELS["recommended"])
    compress_with_pymupdf_params(src, out, dpi_target, jpeg_quality)


# (dpi, jpeg quality) steps from best-quality to most-aggressive, used to search
# for a "custom size" target. Ghostscript's 3 presets aren't granular enough for
# this, so custom-size mode always uses the PyMuPDF path.
TARGET_SIZE_STEPS = [
    (300, 90), (200, 80), (150, 70), (120, 60),
    (100, 50), (90, 40), (72, 30), (72, 20), (50, 12),
]


def compress_to_target(src: str, out: str, target_bytes: int, job_dir) -> None:
    """Tries each step from best quality down until the result fits under
    target_bytes; keeps the smallest attempt if none do."""
    best_path = None
    best_size = None
    for i, (dpi, quality) in enumerate(TARGET_SIZE_STEPS):
        attempt = job_dir / f"attempt_{i}.pdf"
        compress_with_pymupdf_params(src, str(attempt), dpi, quality)
        size = attempt.stat().st_size
        if best_size is None or size < best_size:
            best_path, best_size = attempt, size
        if size <= target_bytes:
            break
    shutil.copyfile(best_path, out)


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

    try:
        if level == "custom":
            compress_to_target(str(src), str(out_path), target_size_kb * 1024, job_dir)
        else:
            ok = compress_with_ghostscript(str(src), str(out_path), level)
            if not ok:
                compress_with_pymupdf(str(src), str(out_path), level)
    except Exception as exc:
        delete_job_dir(job_dir)
        raise HTTPException(400, f"Could not compress PDF: {exc}") from exc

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
