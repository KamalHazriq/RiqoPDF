"""MuPDF only says which letter a glyph stands for if the glyph is a letter of
its own. In Arabic, Hindi or Tamil many are joined or change shape, and those
could be read but not searched or copied. The font knows what they're made of."""

import io
import re

import pymupdf as fitz
from fontTools.ttLib import TTFont

BLOCK = 100  # The most entries a list may have


def label_glyphs(doc: fitz.Document) -> None:
    """Complete the letters of every font in a file that MuPDF wrote. Has to
    happen before the fonts are cut down to the glyphs in use."""
    fonts = {font[0] for page in doc for font in page.get_fonts()}
    for xref in fonts:
        kind, target = doc.xref_get_key(xref, "ToUnicode")
        _, file_type, _, font_file = doc.extract_font(xref)
        # The other types have no rules for joining letters.
        if kind != "xref" or file_type not in ("ttf", "otf"):
            continue
        map_xref = int(target.split()[0])
        known = doc.xref_stream(map_xref).decode()
        entries = [f"<{glyph:04x}> <{text.encode('utf-16-be').hex()}>" for glyph, text in sorted(_made_of(font_file).items())]
        blocks = [entries[i : i + BLOCK] for i in range(0, len(entries), BLOCK)]
        added = "".join(f"{len(block)} beginbfchar\n" + "\n".join(block) + "\nendbfchar\n" for block in blocks)
        doc.update_stream(map_xref, re.sub(r"(?=^endcmap)", added, known, count=1, flags=re.MULTILINE).encode())


def _made_of(font_file: bytes) -> dict[int, str]:
    """The letters behind each glyph that isn't simply a letter."""
    font = TTFont(io.BytesIO(font_file), lazy=True)
    if "GSUB" not in font or not font["GSUB"].table.LookupList:
        return {}
    letters: dict[str, str] = {}
    for code, glyph in sorted(font.getBestCmap().items()):
        letters.setdefault(glyph, chr(code))
    plain = set(letters)
    rules = [rule for lookup in font["GSUB"].table.LookupList.Lookup for table in lookup.SubTable for rule in _rules(table)]
    # A shape can be made of others that are made of others.
    for _ in range(8):
        before = len(letters)
        for parts, result in rules:
            if result not in letters and all(part in letters for part in parts):
                letters[result] = "".join(letters[part] for part in parts)
        if len(letters) == before:
            break
    return {font.getGlyphID(glyph): text for glyph, text in letters.items() if glyph not in plain}


def _rules(table) -> list[tuple[list[str], str]]:
    """What a table replaces with what."""
    table = getattr(table, "ExtSubTable", table)
    if hasattr(table, "ligatures"):
        return [([first, *lig.Component], lig.LigGlyph) for first, ligs in table.ligatures.items() for lig in ligs]
    if hasattr(table, "alternates"):
        return [([glyph], other) for glyph, others in table.alternates.items() for other in others]
    replaced = getattr(table, "mapping", {})
    return [([glyph], new if isinstance(new, str) else new[0]) for glyph, new in replaced.items() if new]
