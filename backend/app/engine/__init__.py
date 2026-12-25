"""The tools that work on the PDF itself, without a web framework or outside
programs, so the same code runs on the server and in the visitor's browser
(through Pyodide, see frontend/lib/engine.worker.ts).

Only import what Pyodide has: PyMuPDF, pypdf, python-docx, openpyxl,
python-pptx and pdf2docx. Imports a single tool needs stay in that tool's
module, because the browser downloads each library when it's first used.
"""

from collections.abc import Callable
from dataclasses import dataclass
from importlib import import_module
from pathlib import Path

from .errors import ToolError
from .pages import check_pdf
from .scans import unread_pages

__all__ = ["TOOLS", "ToolError", "prepare", "run"]

OFFICE = "application/vnd.openxmlformats-officedocument"


@dataclass(frozen=True)
class Tool:
    module: str
    output: str  # File name of the result
    media_type: str
    action: str  # For "Could not <action>: ..."
    has_route: bool = True  # Off for steps that only make sense in the browser


TOOLS = {
    "compress-pdf": Tool("compress", "compressed.pdf", "application/pdf", "compress PDF"),
    "redact-pdf": Tool("redact", "redacted.pdf", "application/pdf", "redact PDF"),
    "repair-pdf": Tool("repair", "repaired.pdf", "application/pdf", "repair PDF"),
    "pdf-to-word": Tool("word", "converted.docx", f"{OFFICE}.wordprocessingml.document", "convert PDF to Word"),
    "pdf-to-excel": Tool("excel", "converted.xlsx", f"{OFFICE}.spreadsheetml.sheet", "convert PDF to Excel"),
    "pdf-to-powerpoint": Tool(
        "powerpoint", "converted.pptx", f"{OFFICE}.presentationml.presentation", "convert PDF to PowerPoint"
    ),
    "pdf-to-html": Tool("html", "converted.html", "text/html", "convert PDF to HTML"),
    "pdf-to-markdown": Tool("markdown", "converted.md", "text/markdown", "convert PDF to Markdown"),
    "read-text": Tool("read_text", "text.json", "application/json", "read this PDF", has_route=False),
    "translate-pdf": Tool("translate", "translated.pdf", "application/pdf", "translate PDF", has_route=False),
}
NEED_TEXT = {"read-text", *(tool for tool in TOOLS if tool.startswith("pdf-to-"))}


def prepare(tool: str, src: Path) -> list[int]:
    """Check that the PDF can be used, before `run`. Returns the scanned pages
    (0-based) that need a text layer first, for the tools that read text."""
    if tool == "repair-pdf":
        check_pdf(src, "No readable pages could be recovered")
    else:
        check_pdf(src)
    return unread_pages(src) if tool in NEED_TEXT else []


def run(tool: str, src: Path, out: Path, options: dict[str, str]) -> dict[str, str]:
    """Run one tool. Options are the form fields. Returns facts about the
    result, as the response headers the site reads. Anything the user should
    know about comes back as a ToolError."""
    work: Callable[[Path, Path, dict[str, str]], dict[str, str]] = import_module(f".{TOOLS[tool].module}", __name__).run
    try:
        return work(src, out, options)
    except ToolError:
        raise
    except Exception as exc:
        raise ToolError(400, f"Could not {TOOLS[tool].action}: {exc}") from exc
