"""Telling scanned pages, which are only a picture, from ordinary ones."""

from pathlib import Path

import pymupdf as fitz

INVISIBLE = 3  # PDF text rendering mode


def _is_unread(page: fitz.Page) -> bool:
    if page.get_text().strip():
        return False
    covered = sum((fitz.Rect(info["bbox"]) & page.rect).get_area() for info in page.get_image_info())
    return covered > 0.5 * page.rect.get_area()


def unread_pages(src: Path) -> list[int]:
    """The scanned pages (0-based) whose text nobody has read yet."""
    with fitz.open(str(src)) as doc:
        return [page.number for page in doc if _is_unread(page)]


def read_page_count(src: Path) -> int:
    """How many pages are scans with a text layer, from OCR here or elsewhere."""
    with fitz.open(str(src)) as doc:
        return sum({span["type"] for span in page.get_texttrace()} == {INVISIBLE} for page in doc)
