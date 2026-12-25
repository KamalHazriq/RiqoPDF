"""Removing text, or whatever sits in an area of a page, from a PDF for good.

Blacking out the page isn't enough on its own: the same words often sit in
bookmarks, comments, form fields, link targets, accessibility text and
metadata, all of which survive a page-level redaction and are easy to read.
"""

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from functools import partial
from pathlib import Path

import pymupdf as fitz
from pymupdf import mupdf
from pypdf.generic import ArrayObject, ByteStringObject, ContentStream, DictionaryObject, TextStringObject

from .pages import as_pdf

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


def _children(container: mupdf.PdfObj) -> Iterator[tuple[mupdf.PdfObj, Callable[[mupdf.PdfObj], None]]]:
    """Each value of a dictionary or array, and a way to replace it."""
    if mupdf.pdf_is_array(container):
        for i in range(mupdf.pdf_array_len(container)):
            yield mupdf.pdf_array_get(container, i), partial(mupdf.pdf_array_put, container, i)
    elif mupdf.pdf_is_dict(container):
        for i in range(mupdf.pdf_dict_len(container)):
            key = mupdf.pdf_dict_get_key(container, i)
            yield mupdf.pdf_dict_get_val(container, i), partial(mupdf.pdf_dict_put, container, key)


def _scrub_strings(container: mupdf.PdfObj, pattern: re.Pattern[str]) -> int:
    """Replace matches in a dictionary or array and what's directly inside it.
    Objects it only refers to are visited on their own by the caller."""
    count = 0
    for value, replace in list(_children(container)):
        if mupdf.pdf_is_indirect(value):
            continue
        if mupdf.pdf_is_string(value):
            cleaned, hits = pattern.subn(REPLACEMENT, mupdf.pdf_to_text_string(value))
            if hits:
                replace(mupdf.pdf_new_text_string(cleaned))
                count += hits
        else:
            count += _scrub_strings(value, pattern)
    return count


def _objects(doc: fitz.Document) -> Iterator[tuple[int, mupdf.PdfObj]]:
    pdf = as_pdf(doc)
    for xref in range(1, doc.xref_length()):
        yield xref, mupdf.pdf_load_object(pdf, xref)


def _get(container: mupdf.PdfObj, *keys: str) -> mupdf.PdfObj:
    for key in keys:
        container = mupdf.pdf_dict_gets(container, key)
    return container


def _scrub_document(doc: fitz.Document, pattern: re.Pattern[str], targets: set[int]) -> int:
    """Clean every text string outside the page content, plus XMP metadata.
    Comments on pages the user didn't select are left as they are."""
    skip = set()
    for page in doc:
        if page.number not in targets:
            skip.add(page.xref)
            skip.update(xref for xref, *_ in page.annot_xrefs())

    # A second copy of every form value, which nothing else here can clean.
    form = _get(mupdf.pdf_trailer(as_pdf(doc)), "Root", "AcroForm")
    if mupdf.pdf_is_dict(form):
        mupdf.pdf_dict_dels(form, "XFA")

    count = 0
    for xref, obj in _objects(doc):
        if xref in skip:
            continue
        if mupdf.pdf_to_name(_get(obj, "Type")) == "Metadata" and doc.xref_is_stream(xref):
            if pattern.search(doc.xref_stream(xref).decode("utf-8", "ignore")):
                doc.update_stream(xref, b" ")
                count += 1
        count += _scrub_strings(obj, pattern)
    return count


def _scrub_marked_content(doc: fitz.Document, xref: int, pattern: re.Pattern[str] | None) -> int:
    """Clean the text alternatives written among the drawing instructions, for
    screen readers and copy-paste. Without a pattern, drop them all."""
    raw = doc.xref_stream(xref)
    if b"BDC" not in raw and b"DP" not in raw:
        return 0
    content = ContentStream(None, None)
    content.set_data(raw)
    count, changed = 0, False
    for operands, operator in content.operations:
        if operator not in (b"BDC", b"DP") or len(operands) != 2 or not isinstance(operands[1], DictionaryObject):
            continue
        if pattern:
            hits = _scrub_properties(operands[1], pattern)
            count += hits
            changed = changed or bool(hits)
        else:
            changed = any([operands[1].pop(key, None) is not None for key in TEXT_ALTERNATIVES]) or changed
    if changed:
        content.operations = content.operations  # Writes the instructions out again.
        doc.update_stream(xref, content.get_data())
    return count


def _scrub_properties(container: DictionaryObject | ArrayObject, pattern: re.Pattern[str]) -> int:
    count = 0
    pairs = enumerate(container) if isinstance(container, ArrayObject) else container.items()
    for key, value in list(pairs):
        if isinstance(value, (DictionaryObject, ArrayObject)):
            count += _scrub_properties(value, pattern)
        elif isinstance(value, (TextStringObject, ByteStringObject)):
            text = value if isinstance(value, str) else value.decode("latin-1")
            cleaned, hits = pattern.subn(REPLACEMENT, text)
            if hits:
                container[key] = TextStringObject(cleaned)
                count += hits
    return count


def _page_streams(doc: fitz.Document, pages: set[int]) -> list[int]:
    """The drawing instructions of these pages and of anything they embed."""
    streams = []
    for index in pages:
        page = doc[index]
        # One stream per page, because an instruction can start in one and end in the next.
        whole = page.read_contents()
        if contents := page.get_contents():
            doc.update_stream(contents[0], whole)
            doc.xref_set_key(page.xref, "Contents", f"{contents[0]} 0 R")
            streams.append(contents[0])
        streams.extend(xref for xref, *_ in page.get_xobjects())
    return list(dict.fromkeys(streams))


def _drop_area_alternatives(doc: fitz.Document, areas: list[Area]) -> None:
    """A marked area doesn't say which words it covers, so remove every text
    alternative on its page rather than guess which ones repeat them."""
    pages = {area.page for area in areas}
    for xref in _page_streams(doc, pages):
        _scrub_marked_content(doc, xref, None)
    marked = {doc[index].xref for index in pages}
    for _, obj in _objects(doc):
        # Only parts of the document's structure have both of these.
        if mupdf.pdf_is_name(_get(obj, "S")) and mupdf.pdf_is_dict(_get(obj, "P")):
            page = _get(obj, "Pg")
            if not mupdf.pdf_is_dict(page) or mupdf.pdf_to_num(page) in marked:
                for key in TEXT_ALTERNATIVES:
                    mupdf.pdf_dict_dels(obj, key[1:])


def _drop_page_copies(doc: fitz.Document, pages: set[int]) -> None:
    """Miniature pictures and editing data that still show the page as it was."""
    for index in pages:
        for key in ("Thumb", "PieceInfo"):
            if doc.xref_get_key(doc[index].xref, key)[0] != "null":
                doc.xref_set_key(doc[index].xref, key, "null")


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

    with fitz.open(stage) as doc:
        if pattern:
            count += _scrub_document(doc, pattern, targets)
            count += sum(_scrub_marked_content(doc, xref, pattern) for xref in _page_streams(doc, targets))
        if areas:
            _drop_area_alternatives(doc, areas)
        _drop_page_copies(doc, {area.page for area in areas} | (targets if pattern else set()))
        # Drops the thumbnails and the like, now that nothing points to them.
        doc.save(out, garbage=4, deflate=True)
    stage.unlink()

    if count:
        _verify(out, terms, pattern, targets, areas)
    return count, attachments
