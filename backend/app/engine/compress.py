import math
import shutil
import subprocess
from pathlib import Path

import pymupdf as fitz
from pymupdf import mupdf

from .errors import ToolError
from .pages import as_pdf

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
    width = int(doc.xref_get_key(xref, "Width")[1] or 0)
    scale = dpi_target * shown_width / 72 / width if width else 1
    try:
        pix = _decoded(doc, xref, min(scale, 1))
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


def _decoded(doc: fitz.Document, xref: int, scale: float) -> fitz.Pixmap:
    """An image at `scale` or a bit larger. JPEGs can be read at a half or a
    quarter of their size, which is much quicker for photos."""
    image = mupdf.pdf_load_image(as_pdf(doc), mupdf.pdf_new_indirect(as_pdf(doc), xref, 0))
    size = mupdf.FzMatrix(image.w() * scale, 0, 0, image.h() * scale, 0, 0)
    everything = mupdf.FzIrect(fitz.FZ_MIN_INF_RECT, fitz.FZ_MIN_INF_RECT, fitz.FZ_MAX_INF_RECT, fitz.FZ_MAX_INF_RECT)
    pixmap, *_ = mupdf.fz_get_pixmap_from_image(image, everything, size)
    return fitz.Pixmap("raw", pixmap)


def shown_widths(doc: fitz.Document) -> dict[int, float]:
    """Each image's xref and the widest it's shown, in points."""
    widths: dict[int, float] = {}
    for page in doc:
        for info in page.get_image_info(xrefs=True):
            a, b, *_ = info["transform"]  # The bbox would be wrong for turned images.
            widths[info["xref"]] = max(widths.get(info["xref"], 0), math.hypot(a, b))
    widths.pop(0, None)  # Inline images have no xref.
    return widths


MAX_COMPARED_PAGES = 20
FONTS_WORTH_SHRINKING = 0.02  # Of the file


def _font_bytes(doc: fitz.Document) -> int:
    descriptors = (xref for xref in range(1, doc.xref_length()) if doc.xref_get_key(xref, "Type")[1] == "/FontDescriptor")
    files = {
        int(value.split()[0])
        for xref in descriptors
        for key in ("FontFile", "FontFile2", "FontFile3")
        for kind, value in [doc.xref_get_key(xref, key)]
        if kind == "xref"
    }
    return sum(len(doc.xref_stream_raw(xref) or b"") for xref in files)


def _pages_per_font(doc: fitz.Document) -> list[int]:
    """The first page that uses each font."""
    first: dict[int, int] = {}
    for page in doc:
        for xref, *_ in page.get_fonts():
            first.setdefault(xref, page.number)
    return sorted(set(first.values()))[:MAX_COMPARED_PAGES]


def subset_fonts(src: Path, out: Path) -> Path:
    """Keep only the letters each font is used for. Returns the file to go on
    with, which is `src` when nothing was gained or a page came out different."""
    with fitz.open(str(src)) as doc:
        if doc.is_form_pdf:
            return src  # People still have to type in those fonts.
        if _font_bytes(doc) < src.stat().st_size * FONTS_WORTH_SHRINKING:
            return src
        pages = _pages_per_font(doc)
        before = [doc[number].get_pixmap(dpi=72).digest for number in pages]
        try:
            doc.subset_fonts()
            doc.save(out, garbage=4, deflate=True, use_objstms=True)
        except Exception:
            return src
    with fitz.open(str(out)) as doc:
        after = [doc[number].get_pixmap(dpi=72).digest for number in pages]
    return out if after == before and out.stat().st_size < src.stat().st_size else src


def shrink_images(src: str, out: str, dpi: int, quality: int) -> None:
    with fitz.open(src) as doc:
        for xref, width in shown_widths(doc).items():
            recompress_image(doc, xref, width, dpi, quality)
        doc.save(out, garbage=4, deflate=True, clean=True, use_objstms=True)


def compress_to_level(src: Path, out: Path, level: str) -> None:
    """Shrink the fonts and images. Where Ghostscript is installed, try that
    as well and keep the smaller file: it can win on drawings."""
    attempts = [src]
    ghostscript, shrunk = out.with_name("ghostscript.pdf"), out.with_name("shrunk.pdf")
    if not has_form_fields(src) and compress_with_ghostscript(str(src), str(ghostscript), level):
        attempts.append(ghostscript)
    lean = subset_fonts(src, out.with_name("fonts.pdf"))
    shrink_images(str(lean), str(shrunk), *LEVELS[level])
    attempts += [lean, shrunk]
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
    src = subset_fonts(src, out.with_name("fonts.pdf"))
    low, high = 0, len(TARGET_SIZE_STEPS) - 1
    while low < high:
        middle = (low + high) // 2
        shrink_images(str(src), str(out), *TARGET_SIZE_STEPS[middle])
        if out.stat().st_size <= target_bytes:
            high = middle
        else:
            low = middle + 1
    shrink_images(str(src), str(out), *TARGET_SIZE_STEPS[low])


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    level = options.get("level", "recommended")
    if level != "custom" and level not in LEVELS:
        raise ToolError(400, "level must be one of: extreme, recommended, low, custom")
    target = 0
    if level == "custom":
        try:
            target = int(options.get("target_size_kb", "")) * 1024
        except ValueError:
            pass
        if target <= 0:
            raise ToolError(400, "target_size_kb must be a positive number for custom compression")
        compress_to_target(src, out, target)
    else:
        compress_to_level(src, out, level)

    # Re-encoding an already-compact PDF can make it bigger. Hand back the
    # original in that case instead of a "compressed" file that grew.
    original_size = src.stat().st_size
    if out.stat().st_size >= original_size:
        shutil.copyfile(src, out)
    compressed_size = out.stat().st_size
    reduction_pct = round((1 - compressed_size / original_size) * 100, 1) if original_size else 0

    facts = {
        "X-Original-Size": str(original_size),
        "X-Compressed-Size": str(compressed_size),
        "X-Reduction-Percent": str(reduction_pct),
    }
    if level == "custom":
        facts["X-Target-Met"] = "true" if compressed_size <= target else "false"
    return facts
