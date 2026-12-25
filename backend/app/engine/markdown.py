import re
from pathlib import Path


from .scans import read_page_count
from .structure import Element, Run, Table, Text, document_pages

SPECIAL = re.compile(r"([\\`*<\[\]]|(?<!\w)_|_(?!\w))")
LINE_START = re.compile(r"^(#{1,6}\s|>|[-+]\s|\d+[.)]\s)")


def _escape(text: str) -> str:
    return SPECIAL.sub(r"\\\1", text)


def _inline(runs: list[Run], plain: bool = False) -> str:
    parts = []
    for run in runs:
        core = run.text.strip()
        if not core:
            parts.append(run.text)
            continue
        text = _escape(core)
        if not plain:
            mark = ("**" if run.bold else "") + ("*" if run.italic else "")
            text = f"{mark}{text}{mark[::-1]}"
        if run.link:
            text = f"[{text}](<{run.link.replace('>', '%3E')}>)"
        # Emphasis only counts when it touches the word, so keep spaces outside.
        lead = run.text[: len(run.text) - len(run.text.lstrip())]
        parts.append(lead + text + run.text[len(run.text.rstrip()) :])
    return "".join(parts)


def _table(table: Table) -> str:
    rows = [[_escape(cell).replace("|", "\\|") for cell in row] for row in table.rows]
    lines = [f"| {' | '.join(row)} |" for row in rows]
    lines.insert(1, f"|{' --- |' * len(rows[0])}")
    return "\n".join(lines)


def to_markdown(elements: list[Element]) -> str:
    out = ""
    in_list = False
    for element in elements:
        if isinstance(element, Table):
            text, item = _table(element), False
        elif isinstance(element, Text):
            item = bool(element.marker)
            if element.level:
                text = f"{'#' * element.level} {_inline(element.runs, plain=True)}"
            elif item:
                text = f"{element.marker if element.marker[0].isdigit() else '-'} {_inline(element.runs)}"
            else:
                text = LINE_START.sub(r"\\\1", _inline(element.runs))
        else:
            continue
        out += ("\n" if item and in_list else "\n\n") + text
        in_list = item
    return out.strip()


def write_markdown(src: Path, out: Path, scanned: bool = False) -> None:
    pages = [to_markdown(elements) for elements in document_pages(str(src), pictures=False, scanned=scanned)]
    out.write_text("\n\n".join(page for page in pages if page) + "\n", encoding="utf-8")


def run(src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    scanned = read_page_count(src)
    write_markdown(src, out, bool(scanned))
    return {"X-Scanned-Pages": str(scanned)}
