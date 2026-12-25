"""Opening PDFs and reading page numbers."""

from pathlib import Path

import pymupdf as fitz
from pymupdf import mupdf

from .errors import ToolError

# Upper bound on how many pages one page spec may list, so a crafted spec
# ("1-9999999999", or "1-500" repeated thousands of times) can't exhaust memory.
MAX_LISTED_PAGES = 20_000

UNREADABLE = "This file isn't a readable PDF. If it's damaged, try Repair PDF first."


def as_pdf(doc: fitz.Document) -> mupdf.PdfDocument:
    """For the parts of MuPDF that PyMuPDF has no function for."""
    return doc.this if isinstance(doc.this, mupdf.PdfDocument) else mupdf.pdf_specifics(doc.this)


def check_pdf(path: Path, unreadable: str = UNREADABLE) -> None:
    """The checks every PDF tool needs: it opens, and it isn't locked. Without
    this an encrypted file reaches tools that mishandle it. Ghostscript, for
    one, "succeeds" and writes a single blank page."""
    try:
        with fitz.open(str(path), filetype="pdf") as doc:
            locked = doc.needs_pass
            page_count = 0 if locked else doc.page_count
    except Exception as exc:
        raise ToolError(400, unreadable) from exc
    if locked:
        raise ToolError(400, "This PDF is password-protected. Unlock it first, then try again.")
    if page_count == 0:
        raise ToolError(400, unreadable)


def parse_page_sequence(pages_spec: str, page_count: int) -> list[int]:
    """Parse a 1-based spec like '3,1,5-7' into 0-based indices, keeping the
    order given and any repeats. '5-' runs to the last page."""
    sequence: list[int] = []
    for part in pages_spec.split(","):
        part = part.strip()
        if not part:
            continue
        first, dash, last = part.partition("-")
        try:
            start = int(first)
            end = start if not dash else int(last) if last.strip() else page_count
        except ValueError:
            raise ToolError(400, f'"{part}" isn\'t a page number or range. Use a format like 1,3,5-7.') from None
        # Check the ends before expanding, so a huge range costs nothing.
        for page in (start, end):
            if not 1 <= page <= page_count:
                raise ToolError(400, f"Page {page} is out of range (1-{page_count})")
        step = 1 if end >= start else -1
        sequence.extend(range(start - 1, end - 1 + step, step))
        if len(sequence) > MAX_LISTED_PAGES:
            raise ToolError(400, f"Too many pages listed (max {MAX_LISTED_PAGES})")
    return sequence


def parse_page_indices(pages_spec: str, page_count: int) -> list[int]:
    """Parse a 1-based spec like '1,3,5-7' into 0-based sorted unique indices."""
    return sorted(set(parse_page_sequence(pages_spec, page_count)))
