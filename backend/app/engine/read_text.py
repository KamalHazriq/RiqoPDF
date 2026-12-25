"""The paragraphs of a PDF as JSON, for the tools that work on its words."""

import json
from pathlib import Path

import pymupdf as fitz

from .errors import ToolError
from .paragraphs import read_paragraphs, sideways_lines


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    with fitz.open(str(src)) as doc:
        found = []
        sideways = 0
        for page in doc:
            page.remove_rotation()
            sideways += sideways_lines(page)
            for paragraph in read_paragraphs(page):
                found.append(
                    {
                        "page": page.number + 1,
                        "text": paragraph.text,
                        "html": paragraph.html if paragraph.translatable else "",
                        "size": round(paragraph.size, 1),
                    }
                )
    if not any(item["html"] for item in found):
        raise ToolError(422, "There's no text in this PDF")
    out.write_text(json.dumps(found, ensure_ascii=False), encoding="utf-8")
    return {"X-Sideways-Lines": str(sideways)}
