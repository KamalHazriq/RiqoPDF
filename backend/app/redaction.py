"""Removing text, or whatever sits in an area of a page, from a PDF for good.

Blacking out the page isn't enough on its own: the same words often sit in
bookmarks, comments, form fields, link targets, accessibility text and
metadata, all of which survive a page-level redaction and are easy to read.
"""

import re
from dataclasses import dataclass
from pathlib import Path

import fitz  # PyMuPDF
import pikepdf

REPLACEMENT = "[redacted]"
TEXT_ALTERNATIVES = ("/ActualText", "/Alt", "/E")
TEXT_FIELDS = (fitz.PDF_WIDGET_TYPE_TEXT, fitz.PDF_WIDGET_TYPE_COMBOBOX, fitz.PDF_WIDGET_TYPE_LISTBOX)


class RedactionIncomplete(Exception):
    """The text could still be found after redacting."""


@dataclass
class Area:
    """Part of a page as the reader sees it, in percent from the top left."""

    page: int  # 0-based
    x: float
    y: float
    width: float
    height: float

    def on(self, page: fitz.Page) -> fitz.Rect:
        view = page.rect
        x0, y0 = view.x0 + view.width * self.x / 100, view.y0 + view.height * self.y / 100
        return fitz.Rect(x0, y0, x0 + view.width * self.width / 100, y0 + view.height * self.height / 100)


def _pattern(terms: list[str]) -> re.Pattern[str]:
    # Case-insensitive and loose about whitespace, like PyMuPDF's page search.
    # Longest first, so "Ann" can't leave the "ie" of "Annie" behind.
    longest_first = sorted(terms, key=len, reverse=True)
    return re.compile("|".join(r"\s+".join(re.escape(word) for word in term.split()) for term in longest_first), re.I)


def _redact_areas(doc: fitz.Document, areas: list[Area]) -> int:
    for index in sorted({area.page for area in areas}):
        page = doc[index]
        if page.rotation:
            page.remove_rotation()  # Same look, but what you see is where it is.
        boxes = [area.on(page) for area in areas if area.page == index]
        for item in [*page.annots(), *page.widgets()]:
            if any(item.rect.intersects(box) for box in boxes):
                (page.delete_widget if isinstance(item, fitz.Widget) else page.delete_annot)(item)
        for link in page.get_links():
            if any(link["from"].intersects(box) for box in boxes):
                page.delete_link(link)
        for box in boxes:
            page.add_redact_annot(box, fill=(0, 0, 0))
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_PIXELS)
    return len(areas)


def _redact_pages(doc: fitz.Document, terms: list[str], pattern: re.Pattern[str], targets: set[int]) -> int:
    count = 0
    for index in sorted(targets):
        page = doc[index]

        # Comments and form fields go first, so the page search below only sees
        # text that's actually part of the page.
        for annot in list(page.annots()):
            if any(pattern.search(str(value or "")) for value in annot.info.values()):
                page.delete_annot(annot)
                count += 1
        for widget in list(page.widgets(types=TEXT_FIELDS)):
            cleaned, matches = pattern.subn(REPLACEMENT, str(widget.field_value or ""))
            if matches:
                # Not "": PyMuPDF ignores an empty value and keeps the old text.
                widget.field_value = cleaned
                widget.update()
                count += matches

        hits = [rect for term in terms for rect in page.search_for(term)]
        for rect in hits:
            page.add_redact_annot(rect, fill=(0, 0, 0))
        if hits:
            page.apply_redactions()
        count += len(hits)
    return count


def _scrub_strings(container, pattern: re.Pattern[str]) -> int:
    """Replace matches in a dictionary/array and its direct children. Indirect
    children are visited on their own by the caller."""
    if isinstance(container, pikepdf.Array):
        items = list(enumerate(container))
    else:
        items = list(container.items())

    count = 0
    for key, value in items:
        if isinstance(value, pikepdf.String):
            cleaned, hits = pattern.subn(REPLACEMENT, str(value))
            if hits:
                container[key] = pikepdf.String(cleaned)
                count += hits
        elif isinstance(value, (pikepdf.Dictionary, pikepdf.Array)) and not value.is_indirect:
            count += _scrub_strings(value, pattern)
    return count


def _scrub_document(pdf: pikepdf.Pdf, pattern: re.Pattern[str], targets: set[int]) -> int:
    """Clean every text string outside the page content, plus XMP metadata.
    Comments on pages the user didn't select are left as they are."""
    skip = set()
    for index, page in enumerate(pdf.pages):
        if index not in targets:
            skip.add(page.objgen)
            skip.update(annot.objgen for annot in page.get("/Annots", []) if annot.is_indirect)

    # A second copy of every form value, which nothing else here can clean.
    if "/AcroForm" in pdf.Root and "/XFA" in pdf.Root.AcroForm:
        del pdf.Root.AcroForm.XFA

    count = 0
    for obj in pdf.objects:
        if obj.objgen in skip:
            continue
        if isinstance(obj, pikepdf.Stream):
            if obj.get("/Type") == "/Metadata" and pattern.search(obj.read_bytes().decode("utf-8", "ignore")):
                obj.write(b"")
                count += 1
            count += _scrub_strings(obj.stream_dict, pattern)
        elif isinstance(obj, (pikepdf.Dictionary, pikepdf.Array)):
            count += _scrub_strings(obj, pattern)
    return count


def _scrub_marked_content(stream: pikepdf.Stream, pattern: re.Pattern[str] | None) -> int:
    """Clean the text alternatives written among the drawing instructions, for
    screen readers and copy-paste. Without a pattern, drop them all."""
    raw = stream.read_bytes()
    if b"BDC" not in raw and b"DP" not in raw:
        return 0
    count = 0
    instructions = []
    for operands, operator in pikepdf.parse_content_stream(stream):
        if str(operator) in ("BDC", "DP") and len(operands) == 2 and isinstance(operands[1], pikepdf.Dictionary):
            operands = list(operands)
            if pattern:
                count += _scrub_strings(operands[1], pattern)
            else:
                _drop_alternatives(operands[1])
        instructions.append((operands, operator))
    stream.write(pikepdf.unparse_content_stream(instructions))
    return count


def _drop_alternatives(properties: pikepdf.Dictionary) -> None:
    for key in TEXT_ALTERNATIVES:
        if key in properties:
            del properties[key]


def _page_streams(pdf: pikepdf.Pdf, pages: set[int]) -> list[pikepdf.Stream]:
    """The drawing instructions of these pages and of anything they embed."""
    streams = []
    for index in pages:
        page = pdf.pages[index]
        page.contents_coalesce()
        if isinstance(page.get("/Contents"), pikepdf.Stream):
            streams.append(page.Contents)
        waiting, seen = [page.get("/Resources")], set()
        while waiting:
            resources = waiting.pop()
            for _, form in (resources or {}).get("/XObject", {}).items():
                if form.get("/Subtype") == "/Form" and form.objgen not in seen:
                    seen.add(form.objgen)
                    streams.append(form)
                    waiting.append(form.get("/Resources"))
    return streams


def _drop_area_alternatives(pdf: pikepdf.Pdf, areas: list[Area]) -> None:
    """A marked area doesn't say which words it covers, so remove every text
    alternative on its page rather than guess which ones repeat them."""
    pages = {area.page for area in areas}
    for stream in _page_streams(pdf, pages):
        _scrub_marked_content(stream, None)
    marked = {pdf.pages[index].objgen for index in pages}
    for obj in pdf.objects:
        if isinstance(obj, pikepdf.Dictionary) and "/S" in obj and "/P" in obj:
            page = obj.get("/Pg")
            if page is None or page.objgen in marked:
                _drop_alternatives(obj)


def _drop_page_copies(pdf: pikepdf.Pdf, pages: set[int]) -> None:
    """Miniature pictures and editing data that still show the page as it was."""
    for index in pages:
        for key in ("/Thumb", "/PieceInfo"):
            if key in pdf.pages[index]:
                del pdf.pages[index][key]


def _verify(
    path: Path, terms: list[str], pattern: re.Pattern[str] | None, targets: set[int], areas: list[Area]
) -> None:
    """Re-open the finished file and look again."""
    with fitz.open(path) as doc:
        if any(doc[area.page].get_text(clip=area.on(doc[area.page])).strip() for area in areas):
            raise RedactionIncomplete
        if not pattern:
            return
        leftover = any(doc[index].search_for(term) for index in targets for term in terms)
        leftover = leftover or any(pattern.search(str(value or "")) for value in doc.metadata.values())
        leftover = leftover or any(pattern.search(entry[1]) for entry in doc.get_toc())
    if leftover:
        raise RedactionIncomplete


def redact(src: Path, out: Path, terms: list[str], targets: set[int], areas: list[Area]) -> tuple[int, int]:
    """Redact `terms` from the target pages and from document-wide data, and
    everything inside `areas`.

    Returns (places redacted, attached files that weren't searched).
    """
    pattern = _pattern(terms) if terms else None
    stage = out.with_suffix(".stage.pdf")

    with fitz.open(src) as doc:
        count = _redact_areas(doc, areas)
        if pattern:
            count += _redact_pages(doc, terms, pattern, targets)
        attachments = doc.embfile_count()
        # garbage=4 drops the objects redaction orphaned, instead of leaving
        # the original text recoverable inside the file.
        doc.save(stage, garbage=4, deflate=True)

    with pikepdf.open(stage) as pdf:
        if pattern:
            count += _scrub_document(pdf, pattern, targets)
            count += sum(_scrub_marked_content(stream, pattern) for stream in _page_streams(pdf, targets))
        if areas:
            _drop_area_alternatives(pdf, areas)
        _drop_page_copies(pdf, {area.page for area in areas} | (targets if pattern else set()))
        pdf.save(out)
    stage.unlink()

    if count:
        _verify(out, terms, pattern, targets, areas)
    return count, attachments
