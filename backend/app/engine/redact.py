import json
from pathlib import Path

import pymupdf as fitz

from .errors import ToolError
from .pages import parse_page_indices
from .redaction import Area, RedactionIncomplete, redact

MAX_TERMS = 100
MAX_AREAS = 500


def _parse_area(entry: dict) -> Area:
    area = Area(int(entry["page"]) - 1, *(float(entry[key]) for key in ("x", "y", "width", "height")))
    inside = area.page >= 0 and all(0 <= value <= 100 for value in (area.x, area.y, area.width, area.height))
    if not inside or not area.width or not area.height:
        raise ValueError(entry)
    return area


def _parse_areas(payload: str) -> list[Area]:
    """A JSON list of {page, x, y, width, height}, in percent of the page."""
    try:
        areas = [_parse_area(entry) for entry in json.loads(payload)] if payload else []
    except (ValueError, TypeError, KeyError) as exc:
        raise ToolError(400, "The marked areas couldn't be read. Mark them again and retry.") from exc
    if len(areas) > MAX_AREAS:
        raise ToolError(400, f"Mark up to {MAX_AREAS} areas at a time")
    return areas


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    # One piece of text per line. No pages means search all of them.
    lines = (line.strip() for line in options.get("search_text", "").splitlines())
    terms = list(dict.fromkeys(line for line in lines if line))
    marked = _parse_areas(options.get("areas", ""))
    if not terms and not marked:
        raise ToolError(400, "Provide the text to redact, or mark an area")
    if len(terms) > MAX_TERMS:
        raise ToolError(400, f"Search for up to {MAX_TERMS} pieces of text at a time")

    with fitz.open(str(src)) as doc:
        page_count = doc.page_count
    pages = options.get("pages", "")
    targets = set(parse_page_indices(pages, page_count)) if pages else set(range(page_count))
    if any(area.page >= page_count for area in marked):
        raise ToolError(400, f"A marked area is on a page this PDF doesn't have (1-{page_count})")

    try:
        match_count, attachment_count = redact(src, out, terms, targets, marked)
    except RedactionIncomplete as exc:
        raise ToolError(
            422,
            "Some of what you marked couldn't be removed, so no file was produced. "
            "Don't share the original as if it were redacted.",
        ) from exc
    if match_count == 0:
        wanted = ", ".join(f'"{term}"' for term in terms[:3]) + (" and others" if len(terms) > 3 else "")
        raise ToolError(404, f"No matches found for {wanted}")
    return {"X-Redaction-Count": str(match_count), "X-Unchecked-Attachments": str(attachment_count)}
