"""Removing a piece of text from everywhere a PDF can hold it.

Blacking out the page isn't enough on its own: the same words often sit in
bookmarks, comments, form fields, link targets, accessibility text and
metadata, all of which survive a page-level redaction and are easy to read.
"""

import re
from pathlib import Path

import fitz  # PyMuPDF
import pikepdf

REPLACEMENT = "[redacted]"
TEXT_FIELDS = (fitz.PDF_WIDGET_TYPE_TEXT, fitz.PDF_WIDGET_TYPE_COMBOBOX, fitz.PDF_WIDGET_TYPE_LISTBOX)


class RedactionIncomplete(Exception):
    """The text could still be found after redacting."""


def _pattern(text: str) -> re.Pattern[str]:
    # Case-insensitive and loose about whitespace, like PyMuPDF's page search.
    return re.compile(r"\s+".join(re.escape(word) for word in text.split()), re.IGNORECASE)


def _redact_pages(doc: fitz.Document, text: str, pattern: re.Pattern[str], targets: set[int]) -> int:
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

        hits = page.search_for(text)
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


def _verify(path: Path, text: str, pattern: re.Pattern[str], targets: set[int]) -> None:
    """Re-open the finished file and look for the text again."""
    with fitz.open(path) as doc:
        leftover = any(doc[index].search_for(text) for index in targets)
        leftover = leftover or any(pattern.search(str(value or "")) for value in doc.metadata.values())
        leftover = leftover or any(pattern.search(entry[1]) for entry in doc.get_toc())
    if leftover:
        raise RedactionIncomplete


def redact_text(src: Path, out: Path, text: str, targets: set[int]) -> tuple[int, int]:
    """Redact `text` from the target pages and from document-wide data.

    Returns (places redacted, attached files that weren't searched).
    """
    pattern = _pattern(text)
    stage = out.with_suffix(".stage.pdf")

    with fitz.open(src) as doc:
        count = _redact_pages(doc, text, pattern, targets)
        attachments = doc.embfile_count()
        # garbage=4 drops the objects redaction orphaned, instead of leaving
        # the original text recoverable inside the file.
        doc.save(stage, garbage=4, deflate=True)

    with pikepdf.open(stage) as pdf:
        count += _scrub_document(pdf, pattern, targets)
        pdf.save(out)
    stage.unlink()

    if count:
        _verify(out, text, pattern, targets)
    return count, attachments
