"""PDF font names -> the names Word and PowerPoint know."""

import re

# Metric-compatible stand-ins and PostScript names, mapped to what's
# installed alongside Office.
OFFICE_FONTS = {
    "carlito": "Calibri",
    "caladea": "Cambria",
    "liberationsans": "Arial",
    "liberationserif": "Times New Roman",
    "liberationmono": "Courier New",
    "nimbusroman": "Times New Roman",
    "nimbussans": "Arial",
    "helvetica": "Arial",
    "helveticaneue": "Arial",
    "arial": "Arial",
    "arialmt": "Arial",
    "times": "Times New Roman",
    "timesnewroman": "Times New Roman",
    "timesnewromanps": "Times New Roman",
    "timesnewromanpsmt": "Times New Roman",
    "courier": "Courier New",
    "couriernew": "Courier New",
    "couriernewps": "Courier New",
    "couriernewpsmt": "Courier New",
}
STYLE = re.compile(r"[-,](Regular|Roman|Book|Bold|Italic|Oblique|BoldItalic|BoldOblique|BoldMT|ItalicMT|BoldItalicMT)$")


def office_font(pdf_name: str) -> str:
    name = STYLE.sub("", pdf_name.split("+", 1)[-1])
    return OFFICE_FONTS.get(name.lower().replace(" ", ""), name)
