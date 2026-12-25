"""Puts translated paragraphs where the originals were. The translating itself
happens in frontend/lib/translator.worker.ts."""

import io
import json
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import pymupdf as fitz

from .errors import ToolError
from .letters import label_glyphs
from .paragraphs import Paragraph, Piece, attach_bullets, find_walls, read_paragraphs

RIGHT_TO_LEFT = {"ar", "fa", "he", "ug", "ur"}
MARGIN = 2  # Points kept free around neighbours
SCAN_DPI = 100
SCALES = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2]


@dataclass
class Placed:
    paragraph: Paragraph
    text: str
    box: fitz.Rect
    align: str


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    """`translations` holds one string of simple HTML for each paragraph that
    read_text.py listed, in the same order. An empty one stays as it was."""
    translations = json.loads(options["translations"])
    language = options["target"]
    with fitz.open(str(src)) as doc:
        waiting = iter(translations)
        pages: list[tuple[int, list[Placed]]] = []
        for page in doc:
            page.remove_rotation()
            paragraphs = read_paragraphs(page)
            walls = find_walls(page)
            texts = [next(waiting, "") for _ in paragraphs]
            if _is_right_to_left(language):
                attach_bullets(paragraphs)
            placed = [
                Placed(paragraph, text, *_room(page, paragraph, paragraphs, walls, language))
                for paragraph, text in zip(paragraphs, texts)
                if text
            ]
            if placed:
                _erase(page, [item.paragraph for item in placed])
                pages.append((page.number, placed))
        if next(waiting, None) is not None:
            raise ToolError(400, "The translation doesn't belong to this PDF")
        with _set(doc, pages, language) as overlay:
            for i, (number, _) in enumerate(pages):
                doc[number].show_pdf_page(doc[number].rect, overlay, i)
        doc.set_language(language)
        doc.subset_fonts()
        doc.save(out, garbage=4, deflate=True, use_objstms=True)
    return {}


def _set(doc: fitz.Document, pages: list[tuple[int, list[Placed]]], language: str) -> fitz.Document:
    """The translations on otherwise empty pages. One file for all of them, so
    each font is only in there once."""
    data = io.BytesIO()
    writer = fitz.DocumentWriter(data)
    for number, placed in pages:
        device = writer.begin_page(doc[number].rect)
        for item in placed:
            _fitted(item, language).draw(device)
        writer.end_page()
    writer.close()
    overlay = fitz.open("pdf", data)
    label_glyphs(overlay)
    return overlay


def _fitted(item: Placed, language: str) -> fitz.Story:
    """The text, shrunk no more than it takes to fit its box."""
    first = item.paragraph.pieces[0]
    pitch = _line_height(item.paragraph)
    for scale in SCALES:
        story = fitz.Story(_html(item, language, pitch, scale), user_css="body { margin: 0 }")
        # MuPDF sets letters at 80% of their size, in the middle of the line.
        top = first.baseline - (0.8 + (pitch - 1) / 2) * item.paragraph.size * scale
        too_long, filled = story.place(fitz.Rect(item.box.x0, top, item.box.x1, item.box.y1))
        if not too_long and filled[2] <= item.box.x1 + 1:
            break
    return story


def _erase(page: fitz.Page, paragraphs: list[Paragraph]) -> None:
    """Take the letters out. A scan is a picture, so there they're painted over."""
    pieces = [piece for paragraph in paragraphs for piece in _all_pieces(paragraph)]
    links = page.get_links()
    for piece in pieces:
        # A strip through the middle touches every letter of this line, and none of the next.
        middle = (piece.box.y0 + piece.box.y1) / 2
        strip = piece.box.height * 0.1
        page.add_redact_annot(fitz.Rect(piece.box.x0, middle - strip, piece.box.x1, middle + strip), fill=False)
    scanned = [paragraph for paragraph in paragraphs if paragraph.pieces[0].hidden]
    scan = page.get_pixmap(dpi=SCAN_DPI, annots=False) if scanned else None
    page.apply_redactions(
        images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_NONE, text=fitz.PDF_REDACT_TEXT_REMOVE
    )
    kept = {tuple(link["from"]) for link in page.get_links()}
    for link in links:
        if tuple(link["from"]) not in kept:
            page.insert_link(link)
    for paragraph in scanned:
        for piece in _all_pieces(paragraph):
            # From the top of an "l" to the bottom of a "g".
            area = fitz.Rect(
                piece.box.x0 - 1.5, piece.baseline - piece.size * 1.1, piece.box.x1 + 1.5, piece.baseline + piece.size * 0.32
            )
            paper, paragraph.ink = _colors(scan, area)
            page.draw_rect(area, color=None, fill=paper)


def _all_pieces(paragraph: Paragraph) -> list[Piece]:
    return [*paragraph.pieces, *([paragraph.bullet] if paragraph.bullet else [])]


def _colors(scan: fitz.Pixmap, area: fitz.Rect) -> tuple[tuple[float, ...], int]:
    """The paper and the ink in part of a scan: the color most of it has, and
    the one that differs from it the most."""
    zoom = SCAN_DPI / 72
    part = fitz.IRect(area * fitz.Matrix(zoom, zoom)) & scan.irect
    counts = Counter(scan.pixel(x, y)[:3] for y in range(part.y0, part.y1) for x in range(part.x0, part.x1))
    if not counts:
        return (1, 1, 1), 0
    shades: Counter[tuple[int, ...]] = Counter()
    for color, count in counts.items():
        shades[tuple(value // 16 for value in color)] += count
    common = shades.most_common(1)[0][0]
    paper = max((color for color in counts if tuple(value // 16 for value in color) == common), key=counts.__getitem__)
    contrast = sorted(counts.elements(), key=lambda color: -sum(abs(a - b) for a, b in zip(color, paper)))
    red, green, blue = contrast[len(contrast) // 50]  # Not the very darkest speck.
    return tuple(value / 255 for value in paper), red << 16 | green << 8 | blue


def _is_right_to_left(language: str) -> bool:
    return language.split("-")[0] in RIGHT_TO_LEFT


def _room(
    page: fitz.Page, paragraph: Paragraph, everything: list[Paragraph], walls: list[fitz.Rect], language: str
) -> tuple[fitz.Rect, str]:
    """Where the translation goes, and how it's aligned. Other languages need
    more space, so take what's free beside and below."""
    box = fitz.Rect(paragraph.box)
    others = [other.box for other in everything if other is not paragraph and other.pieces[0] is not paragraph.bullet]
    # The lines of a scanned table are part of the picture. They're about halfway between the texts.
    margin = paragraph.size * 0.7 if paragraph.pieces[0].hidden else MARGIN
    beside = [other for other in others + walls if other.y0 < box.y1 - 1 and other.y1 > box.y0 + 1]
    left = max([page.rect.x0, *(other.x1 for other in beside if other.x1 <= box.x0 + 1)]) + margin
    right = min([_text_edge(page, everything), *(other.x0 for other in beside if other.x0 >= box.x1 - 1)]) - margin
    align = _alignment(paragraph, page, left, right, others)
    if align == "center":
        reach = max(min((box.x0 + box.x1) / 2 - left, right - (box.x0 + box.x1) / 2), box.width / 2)
        middle = (box.x0 + box.x1) / 2
        box.x0, box.x1 = middle - reach, middle + reach
    elif align == "right":
        box.x0 = min(box.x0, left)
    elif len(paragraph.pieces) == 1:
        box.x1 = max(box.x1, right)
    elif _is_right_to_left(language) and right - box.x1 < 5 * paragraph.size:
        box.x1 = max(box.x1, right)  # The edge that was ragged is where lines start now.
    below = [other.y0 for other in others + walls if other.y0 >= box.y1 - 1 and other.x0 < box.x1 and other.x1 > box.x0]
    bottom = min([page.rect.y1 - 20, *below]) - 1
    size = paragraph.size
    # Without a little slack, text that fits exactly would be shrunk.
    box.y1 = max(box.y1 + 0.15 * size, min(bottom, box.y1 + max(1.3 * size, 0.35 * box.height)))
    return box, align


def _text_edge(page: fitz.Page, everything: list[Paragraph]) -> float:
    """The right margin, going by where the text on this page ends."""
    left = min(paragraph.box.x0 for paragraph in everything)
    return max(page.rect.x1 - max(left - page.rect.x0, 18), max(paragraph.box.x1 for paragraph in everything))


def _alignment(paragraph: Paragraph, page: fitz.Page, left: float, right: float, others: list[fitz.Rect]) -> str:
    pieces = paragraph.pieces
    if len(pieces) > 1:
        starts = [piece.box.x0 for piece in pieces]
        ends = [piece.box.x1 for piece in pieces]
        if max(starts[1:]) - min(starts[1:]) < 3 and abs(starts[0] - starts[1]) < 40:
            return "left"
        return "right" if max(ends) - min(ends) < 3 else "center"
    box = paragraph.box
    # In line with something else, so being in the middle would be a coincidence.
    if any(abs(other.x0 - box.x0) < 2 for other in others):
        return "left"
    middle = (box.x0 + box.x1) / 2
    for low, high in ((left, right), (page.rect.x0, page.rect.x1)):
        if abs(middle - (low + high) / 2) < 3 and box.x0 - low > box.width * 0.1 + 6:
            return "center"
    return "right" if any(abs(other.x1 - box.x1) < 2 for other in others) else "left"


def _line_height(paragraph: Paragraph) -> float:
    """From one line to the next, as a multiple of the letter size."""
    lines = [piece.baseline for piece in paragraph.pieces]
    pitch = (lines[-1] - lines[0]) / (len(lines) - 1) / paragraph.size if len(lines) > 1 else 1.2
    return min(max(pitch, 1), 2)


def _html(item: Placed, language: str, pitch: float, scale: float) -> str:
    paragraph = item.paragraph
    first = paragraph.pieces[0]
    look = paragraph.style
    direction = "rtl" if _is_right_to_left(language) else "ltr"
    align = item.align
    if direction == "rtl" and align != "center":
        # "Left" means the side where the text starts. Cells of a table stay on
        # the side they were, in line with the numbers in their column.
        align = "right" if first.in_row and align == "left" else "left"
    style = (
        f"margin:0;font-family:{'serif' if first.serif else 'sans-serif'};font-size:{paragraph.size * scale:.2f}px;"
        f"line-height:{pitch:.2f};color:#{look.color if paragraph.ink is None else paragraph.ink:06x};text-align:{align};"
        f"font-weight:{'bold' if look.bold else 'normal'};font-style:{'italic' if look.italic else 'normal'}"
    )
    return f'<p dir="{direction}" lang="{language}" style="{style}">{paragraph.marker}{item.text}</p>'
