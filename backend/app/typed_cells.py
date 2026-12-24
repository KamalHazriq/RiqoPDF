"""Turns text such as "1,284" or "(10.00)" into real spreadsheet numbers."""

import re

NUMBER = re.compile(
    r"""^(?P<open>\()?
        (?P<sign>[-+\u2212])?\s*
        (?P<currency>RM|Rp|S\$|US\$|A\$|HK\$|[$€£¥₹₩฿])?\s*
        (?P<sign2>[-\u2212])?
        (?P<digits>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d+|\d+(?:\.\d+)?)
        \s*(?P<percent>%)?
        (?P<close>\))?$""",
    re.VERBOSE,
)
EXACT_DIGITS = 15  # Excel rounds anything longer, which would corrupt card and account numbers.


def typed_cell(text: str) -> tuple[str | int | float, str]:
    """The value to store and its number format. Codes such as "00417" stay text."""
    match = NUMBER.match(text.strip())
    if not match or bool(match["open"]) != bool(match["close"]):
        return text, "General"
    digits = match["digits"]
    grouped = "," in digits
    if re.fullmatch(r"\d{1,3}(\.\d{3})+,\d+", digits):
        digits = digits.replace(".", "").replace(",", ".")  # 1.234,56
    digits = digits.replace(",", "")
    whole, _, decimals = digits.partition(".")
    if len(whole) > 1 and whole.startswith("0") or len(whole) + len(decimals) > EXACT_DIGITS:
        return text, "General"

    value: int | float = float(digits) if decimals else int(digits)
    if match["open"] or match["sign"] in ("-", "\u2212") or match["sign2"]:
        value = -value
    pattern = ("#,##0" if grouped or match["currency"] else "0") + (f".{'0' * len(decimals)}" if decimals else "")
    if match["percent"]:
        return round(value / 100, len(decimals) + 2), f"{pattern}%"
    if match["currency"]:
        return value, f'"{match["currency"]}{" " if match["currency"].isalpha() else ""}"{pattern}'
    if match["open"]:
        return value, f"{pattern};({pattern})"
    return value, pattern if grouped or decimals else "General"
