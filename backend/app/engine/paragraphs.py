"""Reads a PDF as a list of paragraphs that remember where they stood and what
they looked like. Translate puts each one back in its place, and Summarize
only reads them."""

import html
import re
from dataclasses import dataclass, field
from statistics import median

import pymupdf as fitz

from .structure import BOLD, INLINE_BULLET, ITALIC, NUMBERED, join_lines

SERIF = 1 << 2
SAME_EDGE = 3  # Points
CELL_WORDS = 5
ADDRESS = re.compile(r"\S+@\S+\.\w+$|(https?://|www\.)\S+$", re.IGNORECASE)
# Some programs mark every font as a serif one.
SANS = re.compile(r"sans|arial|helvet|calibri|carlito|verdana|tahoma|segoe|roboto|gothic|open ?sans|lato|inter\b", re.IGNORECASE)
# What text recognition usually makes of a printed bullet.
MISREAD_BULLET = re.compile(r"\s*[¢©°«»eo]\s+(?=[A-Z])")
BULLET_ALONE = re.compile(r"\s*[•◦▪●○■□*·\uf0b7\uf0a7]\s*$")
HYPHENATED = re.compile(r"\w{2}-$")


@dataclass(frozen=True)
class Style:
    bold: bool
    italic: bool
    color: int


@dataclass
class Piece:
    """Text on one line, up to the next wide gap."""

    box: fitz.Rect
    spans: list[tuple[str, Style]]
    baseline: float
    size: float
    serif: bool
    hidden: bool  # The text layer of a scan
    full: bool = True  # Whether the next word had no room left
    in_row: bool = False  # A cell of a table

    @property
    def text(self) -> str:
        return "".join(text for text, _ in self.spans)


@dataclass
class Paragraph:
    page: int
    pieces: list[Piece]
    marker: str = ""  # The bullet or number in front
    box: fitz.Rect = field(default_factory=fitz.Rect)
    ink: int | None = None  # The color of the letters on a scan
    bullet: Piece | None = None  # When it has to move along with the text

    @property
    def size(self) -> float:
        return median(piece.size for piece in self.pieces)

    @property
    def text(self) -> str:
        text = ""
        for piece in self.pieces:
            text = _join(text, piece.text)
        return text[len(self.marker):].strip()

    @property
    def html(self) -> str:
        """The text, with tags around the parts that look different from the rest."""
        runs: list[tuple[str, Style]] = []
        skip = len(self.marker)
        for piece in self.pieces:
            for i, (text, style) in enumerate(piece.spans):
                cut = min(skip, len(text))
                text, skip = text[cut:], skip - cut
                if i == 0 and runs:
                    before, last = runs[-1]
                    joined, text = _join(before, text), text.lstrip()
                    # Whatever joining did to the end of the last run belongs to that run.
                    runs[-1] = (joined[: len(joined) - len(text)], last)
                if runs and runs[-1][1] == style:
                    runs[-1] = (runs[-1][0] + text, style)
                elif text:
                    runs.append((text, style))
        common = self.style
        parts = []
        for text, style in runs:
            part = html.escape(text, quote=False)
            if text.strip():
                part = f"<b>{part}</b>" if style.bold and not common.bold else part
                part = f"<i>{part}</i>" if style.italic and not common.italic else part
                part = f'<span style="color:#{style.color:06x}">{part}</span>' if style.color != common.color else part
            parts.append(part)
        return "".join(parts).strip()

    @property
    def style(self) -> Style:
        """What the whole paragraph has in common, and its main color."""
        spans = [span for piece in self.pieces for span in piece.spans if span[0].strip()]
        return Style(
            all(style.bold for _, style in spans),
            all(style.italic for _, style in spans),
            max(spans, key=lambda span: len(span[0]))[1].color,
        )

    @property
    def translatable(self) -> bool:
        """Numbers, codes and addresses are the same in every language, and a
        translator could garble them."""
        return any(char.isalpha() for char in self.text) and not ADDRESS.match(self.text)


def find_walls(page: fitz.Page) -> list[fitz.Rect]:
    """Lines and boxes that text shouldn't run into, such as a table's."""
    walls = []
    for drawing in page.get_cdrawings():
        for item in drawing["items"]:
            if item[0] == "l":
                walls.append(fitz.Rect(item[1], item[2]).normalize())
            elif item[0] == "re":
                box = fitz.Rect(item[1])
                walls += [fitz.Rect(x, box.y0, x, box.y1) for x in (box.x0, box.x1)]
                walls += [fitz.Rect(box.x0, y, box.x1, y) for y in (box.y0, box.y1)]
    return walls


def _join(first: str, second: str) -> str:
    if HYPHENATED.search(first.rstrip()) and second[:1].islower():
        return first.rstrip()[:-1] + second
    return join_lines(first, second)


def read_paragraphs(page: fitz.Page) -> list[Paragraph]:
    """The horizontal text of a page, in reading order."""
    pieces = _pieces(page)
    if not pieces:
        return []
    rules = [wall for wall in find_walls(page) if wall.width > wall.height]
    page_edge = max(piece.box.x1 for piece in pieces)
    for piece in pieces:
        piece.full = _is_full(piece, pieces, page_edge)
        piece.in_row = _is_cell(piece, pieces)
    paragraphs: list[Paragraph] = []
    for piece in pieces:
        text = piece.text
        if piece.hidden and (misread := MISREAD_BULLET.match(text)):
            text = f"• {text[misread.end():]}"
            piece.spans = [(text, piece.spans[0][1])]
        found = INLINE_BULLET.match(text.lstrip()) or NUMBERED.match(text.lstrip())
        indent = len(text) - len(text.lstrip())
        marker = text[: indent + found.end()] if found else ""
        above = None if marker else next((p for p in reversed(paragraphs[-40:]) if _continues(p, piece, rules)), None)
        if above:
            above.pieces.append(piece)
            above.box |= piece.box
        else:
            paragraphs.append(Paragraph(page.number, [piece], marker, fitz.Rect(piece.box)))
    return paragraphs


def _is_cell(piece: Piece, pieces: list[Piece]) -> bool:
    """Whether this is one of several texts in a row. Two columns of prose
    also stand side by side, but there the lines are longer."""
    if not any(other is not piece and abs(other.box.y1 - piece.box.y1) < piece.size * 0.3 for other in pieces):
        return False
    column = [len(other.text.split()) for other in pieces if abs(other.box.x0 - piece.box.x0) < SAME_EDGE]
    return median(column) <= CELL_WORDS


def _is_full(piece: Piece, pieces: list[Piece], page_edge: float) -> bool:
    """Whether the line ran to the edge of its column, as far as we can tell."""
    column = [p.box.x1 for p in pieces if abs(p.box.x0 - piece.box.x0) < 40]
    edge = max(column) if len(column) > 1 else page_edge
    return piece.box.x1 > edge - piece.size * 5


def attach_bullets(paragraphs: list[Paragraph]) -> None:
    """Bullets that stand on their own, a little to the left of their text,
    become part of it. For languages that start on the other side."""
    for bullet, paragraph in zip(paragraphs[:-1], paragraphs[1:]):
        first = paragraph.pieces[0]
        if (
            BULLET_ALONE.match(bullet.text or bullet.marker)
            and not paragraph.marker
            and abs(bullet.pieces[0].box.y1 - first.box.y1) < first.size * 0.5
            and 0 < first.box.x0 - bullet.box.x1 < first.size * 4
        ):
            paragraph.bullet = bullet.pieces[0]
            paragraph.marker = "• "


def _continues(paragraph: Paragraph, piece: Piece, rules: list[fitz.Rect]) -> bool:
    last = paragraph.pieces[-1]
    if last.in_row and piece.in_row:
        return False
    step = piece.baseline - last.baseline
    size = max(piece.size, last.size)
    # Sizes read off a scan are too small, and differ from line to line.
    if not 0.6 * size < step < (2.2 if piece.hidden else 1.8) * size:
        return False
    if abs(piece.size - last.size) > (0.35 if piece.hidden else 0.08) * last.size or piece.hidden != last.hidden:
        return False
    if _is_bold(piece) != _is_bold(last) and not last.full:
        return False
    top, bottom = (last.box.y0 + last.box.y1) / 2, (piece.box.y0 + piece.box.y1) / 2
    if any(top < rule.y0 < bottom and rule.x0 < piece.box.x1 and rule.x1 > piece.box.x0 for rule in rules):
        return False
    first = paragraph.pieces[0]
    start = piece.box.x0
    # A first line may be indented, and what follows a bullet hangs under its text.
    left = abs(start - last.box.x0) < SAME_EDGE or (
        len(paragraph.pieces) == 1 and -4 * piece.size < start - first.box.x0 < 3 * piece.size and last.full
    )
    centred = abs((piece.box.x0 + piece.box.x1) - (last.box.x0 + last.box.x1)) < SAME_EDGE * 2
    return (left and last.full) or (centred and not left)


def _is_bold(piece: Piece) -> bool:
    return sum(len(text) for text, style in piece.spans if style.bold) * 2 > len(piece.text)


def _is_upright(line: dict) -> bool:
    return abs(line["dir"][1]) < 0.01 and line["dir"][0] > 0


def sideways_lines(page: fitz.Page) -> int:
    """How many lines read_paragraphs leaves out because they're turned."""
    lines = [line for block in page.get_text("dict", flags=0)["blocks"] for line in block.get("lines", [])]
    return sum(not _is_upright(line) and any(char.isalpha() for s in line["spans"] for char in s["text"]) for line in lines)


def _pieces(page: fitz.Page) -> list[Piece]:
    hidden = [fitz.Rect(span["bbox"]) for span in page.get_texttrace() if span["type"] == 3]
    pieces: list[Piece] = []
    for block in page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)["blocks"]:
        for line in block.get("lines", []):
            if not _is_upright(line):
                continue
            spans: list[dict] = []
            for span in [*line["spans"], None]:
                wide = span and not span["text"].strip() and span["bbox"][2] - span["bbox"][0] > span["size"] * 1.5
                if span and not wide:
                    spans.append(span)
                elif spans:
                    pieces += _piece(spans, hidden)
                    spans = []
    return pieces


def _piece(spans: list[dict], hidden: list[fitz.Rect]) -> list[Piece]:
    words = [span for span in spans if span["text"].strip()]
    if not words:
        return []
    box = fitz.Rect(words[0]["bbox"])
    for span in words[1:]:
        box |= fitz.Rect(span["bbox"])
    biggest = max(words, key=lambda span: len(span["text"].strip()))
    texts = [
        (span["text"], Style(bool(span["flags"] & BOLD), bool(span["flags"] & ITALIC), span["color"])) for span in spans
    ]
    unseen = any((box & area).get_area() > 0.5 * area.get_area() for area in hidden)
    return [
        Piece(
            box,
            texts,
            words[0]["origin"][1],
            median(span["size"] for span in words for _ in span["text"].strip()),
            bool(biggest["flags"] & SERIF) and not unseen and not SANS.search(biggest["font"]),
            unseen,
        )
    ]
