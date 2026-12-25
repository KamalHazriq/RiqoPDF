"""Works out what a PDF page says as a document: headings, paragraphs, lists,
tables and pictures. A PDF itself only stores positioned glyphs. The Excel,
Markdown and HTML converters are all built on this, and Word falls back to it."""

import re
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field

import pymupdf as fitz

fitz.no_recommend_layout()  # It prints an advert for another package otherwise.

BOLD, ITALIC = 1 << 4, 1 << 1
MAX_HEADING_LEVEL = 4
SAFE_LINK = re.compile(r"(https?|mailto):", re.IGNORECASE)

# Office draws its bullets with symbol fonts, so they come out of a PDF as
# private-use characters that show as empty boxes anywhere else.
SYMBOL_BULLETS = {"\uf0b7": "•", "\uf0a7": "▪", "\uf06f": "○", "\uf0d8": "➢", "\uf0fc": "✓", "\uf076": "❖"}
BULLET = re.compile(r"[•◦▪●○■□➢✓❖‣⁃∙·・\-–—*\ue000-\uf8ff]$")
# What text recognition usually makes of a printed bullet.
MISREAD_BULLET = re.compile(r"[¢©°«»eo]$")
INLINE_BULLET = re.compile(r"^(?:[•◦▪●○■□➢✓❖‣⁃∙·・\ue000-\uf8ff]\s*|[-–—]\s+)(?=\S)")
NUMBERED = re.compile(r"^(\d{1,3})[.)]\s+(?=\S)")
CJK = re.compile(r"[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]")


@dataclass
class Run:
    text: str
    bold: bool = False
    italic: bool = False
    link: str = ""


@dataclass
class Text:
    """A heading (level 1-4), a list item (marker set) or a paragraph."""

    runs: list[Run]
    level: int = 0
    marker: str = ""  # "•" or a number such as "3."
    y: float = 0

    @property
    def text(self) -> str:
        return "".join(run.text for run in self.runs)


@dataclass
class Table:
    rows: list[list[str]]


@dataclass
class Picture:
    data: bytes
    ext: str
    width: float
    height: float


Element = Text | Table | Picture


@dataclass
class _Line:
    """One run of text on one baseline. Wide gaps start a new one."""

    box: fitz.Rect
    runs: list[Run]
    size: float
    block: int

    @property
    def text(self) -> str:
        return "".join(run.text for run in self.runs)

    @property
    def middle(self) -> float:
        return (self.box.y0 + self.box.y1) / 2


@dataclass
class _Region:
    """A table and the area of the page it replaces."""

    box: fitz.Rect
    table: Table
    members: set[int] = field(default_factory=set)  # indices of the lines it holds
    placed: bool = False


def join_lines(first: str, second: str) -> str:
    """Join text that was only broken by the page width."""
    first, second = first.rstrip(), second.lstrip()
    if not first or not second:
        return first or second
    if CJK.match(first[-1]) and CJK.match(second[0]):
        return first + second
    if first.endswith("\u00ad"):
        return first[:-1] + second
    return f"{first} {second}"


def body_size(doc: fitz.Document) -> float:
    """The size most of the document's letters are set in."""
    sizes: Counter[float] = Counter()
    for page in doc:
        for block in page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    sizes[round(span["size"] * 2) / 2] += len(span["text"].strip())
    return sizes.most_common(1)[0][0] if sizes else 11.0


def heading_sizes(doc: fitz.Document, body: float, scanned: bool) -> list[float]:
    """The smallest size of each heading level, biggest level first. Sizes read
    off a scan wobble by a point or two, so those need a wider berth."""
    smallest, same_level = (1.22, 0.8) if scanned else (1.15, 0.97)
    sizes = {
        _line_size(line)
        for page in doc
        for block in page.get_text("dict", flags=0)["blocks"]
        for line in block.get("lines", [])
        if any(char.isalpha() for span in line["spans"] for char in span["text"])
    }
    levels: list[float] = []
    top = 0.0
    for size in sorted((size for size in sizes if size >= body * smallest), reverse=True):
        if levels and size >= top * same_level:
            levels[-1] = size
        else:
            levels.append(size)
            top = size
    return levels


def _line_size(line: dict) -> float:
    """The size most of a line is set in, to the nearest half point."""
    sizes: Counter[float] = Counter()
    for span in line["spans"]:
        sizes[round(span["size"] * 2) / 2] += len(span["text"].strip())
    middle, seen = sum(sizes.values()) / 2, 0
    for size in sorted(sizes):
        seen += sizes[size]
        if seen >= middle:
            return size
    return 0


def _page_lines(page: fitz.Page, scanned: bool) -> list[_Line]:
    links = [(link["from"], link["uri"]) for link in page.get_links() if SAFE_LINK.match(link.get("uri") or "")]
    lines = []
    for block in page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE | fitz.TEXT_PRESERVE_LIGATURES)["blocks"]:
        for line in block.get("lines", []):
            size = _line_size(line)
            runs: list[Run] = []
            area = fitz.Rect()
            for span in line["spans"]:
                blank = not span["text"].strip()
                if blank and runs and span["bbox"][2] - span["bbox"][0] > size * 1.5:
                    # A gap this wide is a column gap (or follows a bullet).
                    _append_line(lines, area, runs, size, block["number"])
                    runs, area = [], fitz.Rect()
                    continue
                text = "".join(SYMBOL_BULLETS.get(char, char) for char in span["text"] if char.isprintable() or char == " "
                               or "\ue000" <= char <= "\uf8ff")
                if not text:
                    continue
                box = fitz.Rect(span["bbox"])
                centre = (box.tl + box.br) / 2
                link = next((uri for area, uri in links if centre in area), "")
                style = (bool(span["flags"] & BOLD), bool(span["flags"] & ITALIC), link)
                if runs and (runs[-1].bold, runs[-1].italic, runs[-1].link) == style:
                    runs[-1].text += text
                else:
                    runs.append(Run(text, *style))
                if not blank:
                    area = area | box if runs and not area.is_empty else box
            _append_line(lines, area, runs, size, block["number"])
    if scanned:
        for line in lines:
            if MISREAD_BULLET.match(line.text.strip()):
                line.runs = [Run("•")]
    return lines


def _append_line(lines: list[_Line], area: fitz.Rect, runs: list[Run], size: float, block: int) -> None:
    if "".join(run.text for run in runs).strip():
        lines.append(_Line(area, runs, size, block))


def _ruled_tables(page: fitz.Page, lines: list[_Line]) -> list[_Region]:
    regions = []
    for found in page.find_tables().tables:
        rows = [[_cell_text(value) for value in row] for row in found.extract()]
        rows = [row for row in rows if any(row)]
        # A box around a paragraph, or the axes of a chart, isn't a table.
        if len(rows) < 2 or len(rows[0]) < 2 or sum(map(bool, sum(rows, []))) < len(rows):
            continue
        box = fitz.Rect(found.bbox)
        members = {i for i, line in enumerate(lines) if (line.box.tl + line.box.br) / 2 in box}
        regions.append(_Region(box, Table(rows), members))
    return regions


def _cell_text(value: str | None) -> str:
    text = ""
    for part in (value or "").splitlines():
        text = join_lines(text, part)
    return "".join(SYMBOL_BULLETS.get(char, char) for char in text).strip()


def _aligned_tables(lines: list[_Line], taken: set[int]) -> list[_Region]:
    """Tables without ruled lines: rows of text that line up in columns."""
    rows: list[list[int]] = []
    for i in sorted((i for i in range(len(lines)) if i not in taken), key=lambda i: lines[i].middle):
        previous = lines[rows[-1][0]] if rows else None
        if previous and abs(lines[i].middle - previous.middle) < previous.size * 0.4:
            rows[-1].append(i)
        else:
            rows.append([i])
    for row in rows:
        row.sort(key=lambda i: lines[i].box.x0)

    groups: list[list[list[int]]] = []
    current: list[list[int]] = []
    for row in rows:
        first = lines[row[0]]
        # A bullet and its text also sit side by side.
        cells = len(row) - (1 if BULLET.match(first.text.strip()) or NUMBERED.match(first.text.strip() + " x") else 0)
        close = current and first.middle - lines[current[-1][0]].middle < first.size * 5
        if cells >= 2 and (close or not current):
            current.append(row)
        elif current and close and len(row) == 1 and _continues_cell(lines, current, row[0]):
            current.append(row)
        else:
            groups.append(current)
            current = [row] if cells >= 2 else []
    groups.append(current)
    return [region for group in groups if (region := _build_aligned(lines, group))]


def _continues_cell(lines: list[_Line], group: list[list[int]], i: int) -> bool:
    """Whether a lone line is the rest of a cell that wrapped, such as a long
    description. Column one is left out: that's usually the next paragraph."""
    box, above = lines[i].box, group[-1]
    wrapped = [j for j in above if abs(lines[j].box.x0 - box.x0) < 3]
    return bool(wrapped) and wrapped[0] != above[0] and box.y0 - lines[wrapped[0]].box.y1 < lines[i].size * 0.6


def _build_aligned(lines: list[_Line], group: list[list[int]]) -> _Region | None:
    full_rows = [row for row in group if len(row) >= 2]
    if len(full_rows) < 2:
        return None
    columns: list[list[float]] = []
    for box in sorted((lines[i].box for row in group for i in row), key=lambda box: box.x0):
        if columns and box.x0 < columns[-1][1] - 1:
            columns[-1][1] = max(columns[-1][1], box.x1)
        else:
            columns.append([box.x0, box.x1])
    cells = [i for row in full_rows for i in row]
    words_per_cell = sum(len(lines[i].text.split()) for i in cells) / len(cells)
    if len(columns) < 2 or len(cells) < 0.5 * len(full_rows) * len(columns):
        return None
    # Two columns of prose line up too. Table cells are short.
    if len(columns) == 2 and (len(full_rows) < 3 or words_per_cell > 5) or words_per_cell > 8:
        return None

    table: list[list[str]] = []
    for row in group:
        if len(row) >= 2:
            table.append([""] * len(columns))
        for i in row:
            column = next(c for c, (x0, x1) in enumerate(columns) if x0 - 1 <= lines[i].box.x0 <= x1 + 1)
            table[-1][column] = join_lines(table[-1][column], lines[i].text.strip())
    members = {i for row in group for i in row}
    box = fitz.Rect(lines[group[0][0]].box)
    for i in members:
        box |= lines[i].box
    return _Region(box, Table(table), members)


def _pictures(page: fitz.Page, scanned: bool) -> list[tuple[fitz.Rect, Picture]]:
    pictures = []
    for info in page.get_image_info(xrefs=True):
        box = fitz.Rect(info["bbox"]) & page.rect
        if not info["xref"] or box.width < 12 or box.height < 12:
            continue
        if scanned and box.get_area() > 0.5 * page.rect.get_area():
            continue  # The scan itself: its text has been read already.
        if data := extract_picture(page.parent, info["xref"]):
            pictures.append((box, Picture(*data, box.width, box.height)))
    return pictures


def extract_picture(doc: fitz.Document, xref: int) -> tuple[bytes, str] | None:
    """One image as (bytes, "jpeg" or "png"), with its transparency applied."""
    try:
        image = doc.extract_image(xref)
        if image["ext"] == "jpeg" and not image["smask"] and image["colorspace"] in (1, 3):
            return image["image"], "jpeg"
        pix = fitz.Pixmap(doc, xref)
        if pix.colorspace is None or pix.colorspace.n > 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        if image["smask"]:
            pix = fitz.Pixmap(fitz.Pixmap(pix, 0) if pix.alpha else pix, fitz.Pixmap(doc, image["smask"]))
        return pix.tobytes("png"), "png"
    except Exception:
        return None  # One broken image shouldn't cost the whole document.


def _broken_on_purpose(lines: list[_Line], previous: _Line, line: _Line) -> bool:
    """Whether the next word would have fitted on the previous line, as in an
    address. Text that merely ran out of room belongs to the same paragraph."""
    edge = max(other.box.x1 for other in lines if abs(other.box.x0 - previous.box.x0) < 40)
    text = line.text.strip()
    if CJK.match(text):
        word = line.size
    else:
        word = line.box.width * (len(text.split()[0]) + 1) / len(text)
    return previous.box.x1 + word < edge - line.size * 2


def _strip_marker(line: _Line, length: int) -> None:
    for run in line.runs:
        cut = min(length, len(run.text))
        run.text, length = run.text[cut:], length - cut
    line.runs = [run for run in line.runs if run.text]


def _extend(element: Text, line: _Line) -> None:
    last, first = element.runs[-1], line.runs[0]
    joined = join_lines(last.text, first.text)
    if (last.bold, last.italic, last.link) == (first.bold, first.italic, first.link):
        last.text = joined
        element.runs.extend(line.runs[1:])
    else:
        last.text = last.text.rstrip() + (" " if " " in joined[len(last.text.rstrip()) :][:1] else "")
        element.runs.extend(line.runs)


def page_elements(
    page: fitz.Page, body: float, headings: list[float], pictures: bool, scanned: bool
) -> list[Element]:
    """The page's content in reading order."""
    if page.rotation:
        page.remove_rotation()
    lines = _page_lines(page, scanned)
    regions = _ruled_tables(page, lines)
    regions += _aligned_tables(lines, set().union(*(region.members for region in regions)))
    waiting = sorted(_pictures(page, scanned), key=lambda item: item[0].y0) if pictures else []

    elements: list[Element] = []
    current: Text | None = None
    previous: _Line | None = None
    marker = ""
    for i, line in enumerate(lines):
        region = next((region for region in regions if i in region.members), None)
        anchor = region.box if region else line.box
        while waiting and waiting[0][0].y1 <= anchor.y0 + 2:
            elements.append(waiting.pop(0)[1])
            current = None
        if region:
            if not region.placed:
                elements.append(region.table)
                region.placed = True
            current, marker = None, ""
            continue

        text = line.text.strip()
        if BULLET.match(text):
            marker, current = ("•" if text >= "\ue000" else text), None
            previous = line
            continue
        numbered = NUMBERED.match(text)
        level = next((n for n, smallest in enumerate(headings, start=1) if line.size >= smallest), 0)
        level = min(level, MAX_HEADING_LEVEL) if len(text) < 200 else 0
        if not marker and not level:
            if inline := INLINE_BULLET.match(text):
                marker = "•"
                _strip_marker(line, len(line.text) - len(line.text.lstrip()) + inline.end())
            elif numbered:
                marker = f"{numbered[1]}."
                _strip_marker(line, len(line.text) - len(line.text.lstrip()) + numbered.end())
        line.runs[0].text = line.runs[0].text.lstrip()

        continues = (
            current is not None
            and previous is not None
            and not marker
            and (line.block == previous.block or abs(line.box.x0 - previous.box.x0) < 3)
            and current.level == level
            and abs(line.size - previous.size) < (2 if scanned else 1)
            and -line.size < line.box.y0 - previous.box.y1 < line.size * (1 if scanned else 0.7)
            and not _broken_on_purpose(lines, previous, line)
        )
        if continues:
            _extend(current, line)
        else:
            current = Text(line.runs, level=level, marker=marker, y=line.box.y0)
            elements.append(current)
        marker, previous = "", line

    elements.extend(picture for _, picture in waiting)
    for element in elements:
        if isinstance(element, Text):
            element.runs[-1].text = element.runs[-1].text.rstrip()
    return [element for element in elements if not isinstance(element, Text) or element.text.strip()]


def document_pages(path: str, pictures: bool = True, scanned: bool = False) -> Iterator[list[Element]]:
    """Set `scanned` for text that came from text recognition."""
    with fitz.open(path) as doc:
        body = body_size(doc)
        headings = heading_sizes(doc, body, scanned)
        for page in doc:
            yield page_elements(page, body, headings, pictures, scanned)
