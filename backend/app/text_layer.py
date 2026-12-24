"""Adds searchable text to scanned pages, with Tesseract through ocrmypdf."""

from pathlib import Path

import fitz  # PyMuPDF
import ocrmypdf
from fastapi import HTTPException

from .languages import LANGUAGES, MAX_LANGUAGES


def parse_languages(spec: str) -> list[str]:
    """ "eng+msa" or "eng,msa" -> ["eng", "msa"]"""
    codes = list(dict.fromkeys(code.strip() for code in spec.replace("+", ",").split(",") if code.strip()))
    if not codes or any(code not in LANGUAGES for code in codes):
        raise HTTPException(400, f"language must be one or more of: {', '.join(LANGUAGES)}")
    if len(codes) > MAX_LANGUAGES:
        raise HTTPException(400, f"Choose up to {MAX_LANGUAGES} languages")
    return codes


def add_text_layer(src: Path, out: Path, languages: list[str], straighten: bool = False) -> None:
    try:
        ocrmypdf.ocr(
            src,
            out,
            language=languages,
            skip_text=True,
            rotate_pages=straighten,
            deskew=straighten,
            output_type="pdf",
            progress_bar=False,
        )
    except ocrmypdf.exceptions.PriorOcrFoundError as exc:
        raise HTTPException(400, "This PDF already has a text layer on every page.") from exc
    except ocrmypdf.exceptions.DigitalSignatureError as exc:
        raise HTTPException(
            400, "This PDF is digitally signed, and adding a text layer would break the signature."
        ) from exc
    except ocrmypdf.exceptions.MissingDependencyError as exc:
        raise HTTPException(
            503, "Text recognition isn't available: Tesseract or one of its languages isn't installed on this server."
        ) from exc


def _is_scan(page: fitz.Page) -> bool:
    if page.get_text().strip():
        return False
    covered = sum((fitz.Rect(info["bbox"]) & page.rect).get_area() for info in page.get_image_info())
    return covered > 0.5 * page.rect.get_area()


def read_scans(src: Path, languages: str) -> tuple[Path, int]:
    """Give scanned pages a text layer so they can be converted like any other.
    Returns the file to use and how many pages had to be read. Files without
    scanned pages come back untouched, at no cost."""
    codes = parse_languages(languages)
    with fitz.open(str(src)) as doc:
        scanned = sum(_is_scan(page) for page in doc)
    if not scanned:
        return src, 0
    out = src.with_name("with-text.pdf")
    add_text_layer(src, out, codes)
    return out, scanned
