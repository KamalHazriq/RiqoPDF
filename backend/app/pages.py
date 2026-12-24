"""Copying a subset of pages into a new PDF without leaking the rest."""

import pikepdf


def copy_pages(source: pikepdf.Pdf, indices: list[int]) -> pikepdf.Pdf:
    """Return a new PDF holding just the given pages, in the given order.

    The pages left out must really be gone. Two things can carry them along:
    links that target another page (pikepdf drops those references when it
    copies between files, pypdf does not), and form fields, whose parent field
    lists its widgets on every other page. The copy has no form dictionary, so
    that parent link has no use there and is removed first.
    """
    out = pikepdf.new()
    for index in indices:
        page = source.pages[index]
        for annot in page.get("/Annots", []):
            if annot.get("/Subtype") == "/Widget" and "/Parent" in annot:
                del annot["/Parent"]
        out.pages.append(page)
    return out
