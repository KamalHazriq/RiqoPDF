"""Rebuilds a PDF's structure (xref, streams) with MuPDF's lenient parser,
recovering whatever pages remain readable in a damaged file."""

from pathlib import Path

import pymupdf as fitz


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    with fitz.open(str(src)) as doc:
        doc.save(out, garbage=4, deflate=True, clean=True)
        return {"X-Recovered-Pages": str(doc.page_count)}
