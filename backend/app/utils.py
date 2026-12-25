from pathlib import Path

from fastapi import HTTPException, UploadFile

from .config import MAX_UPLOAD_BYTES
from .engine.pages import UNREADABLE, check_pdf
from .storage import delete_job_dir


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


def save_pdf(upload: UploadFile, dest: Path, unreadable: str = UNREADABLE) -> Path:
    """save_upload plus the checks every PDF tool needs."""
    save_upload(upload, dest)
    try:
        check_pdf(dest, unreadable)
    except Exception:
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
