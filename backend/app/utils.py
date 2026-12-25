from pathlib import Path

import fitz  # PyMuPDF
from fastapi import HTTPException, UploadFile

from .config import MAX_UPLOAD_BYTES
from .storage import delete_job_dir

# Upper bound on how many pages one page spec may list, so a crafted spec
# ("1-9999999999", or "1-500" repeated thousands of times) can't exhaust memory.
MAX_LISTED_PAGES = 20_000


def save_upload(upload: UploadFile, dest: Path) -> Path:
    """Write an upload into its job dir, removing that dir if the upload fails."""
    size = 0
    try:
        with open(dest, "wb") as f:
            while chunk := upload.file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "File too large (max 100MB)")
                f.write(chunk)
    except Exception:
        delete_job_dir(dest.parent)
        raise
    return dest


def save_pdf(
    upload: UploadFile,
    dest: Path,
    unreadable: str = "This file isn't a readable PDF. If it's damaged, try Repair PDF first.",
) -> Path:
    """save_upload plus the checks every PDF tool needs: it opens, and it isn't
    locked. Without this an encrypted file reaches tools that mishandle it —
    Ghostscript, for one, "succeeds" and writes a single blank page."""
    save_upload(upload, dest)
    try:
        try:
            doc = fitz.open(str(dest), filetype="pdf")
        except Exception as exc:
            raise HTTPException(400, unreadable) from exc
        locked = doc.needs_pass
        page_count = 0 if locked else doc.page_count
        doc.close()
        if locked:
            raise HTTPException(400, "This PDF is password-protected. Unlock it first, then try again.")
        if page_count == 0:
            raise HTTPException(400, unreadable)
    except HTTPException:
        delete_job_dir(dest.parent)
        raise
    return dest


def require_pdf(filename: str | None) -> None:
    if not filename or not filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Only .pdf files are accepted")


def require_extension(filename: str | None, allowed: tuple[str, ...]) -> None:
    if not filename or filename.lower().rsplit(".", 1)[-1] not in allowed:
        allowed_list = ", ".join(f".{e}" for e in allowed)
        raise HTTPException(400, f"Only {allowed_list} files are accepted")


def parse_page_sequence(pages_spec: str, page_count: int) -> list[int]:
    """Parse a 1-based spec like '3,1,5-7' into 0-based indices, keeping the
    order given and any repeats. '5-' runs to the last page."""
    sequence: list[int] = []
    for part in pages_spec.split(","):
        part = part.strip()
        if not part:
            continue
        first, dash, last = part.partition("-")
        try:
            start = int(first)
            end = start if not dash else int(last) if last.strip() else page_count
        except ValueError:
            raise HTTPException(400, f'"{part}" isn\'t a page number or range. Use a format like 1,3,5-7.') from None
        # Check the ends before expanding, so a huge range costs nothing.
        for page in (start, end):
            if not 1 <= page <= page_count:
                raise HTTPException(400, f"Page {page} is out of range (1-{page_count})")
        step = 1 if end >= start else -1
        sequence.extend(range(start - 1, end - 1 + step, step))
        if len(sequence) > MAX_LISTED_PAGES:
            raise HTTPException(400, f"Too many pages listed (max {MAX_LISTED_PAGES})")
    return sequence


def parse_page_indices(pages_spec: str, page_count: int) -> list[int]:
    """Parse a 1-based spec like '1,3,5-7' into 0-based sorted unique indices."""
    return sorted(set(parse_page_sequence(pages_spec, page_count)))
