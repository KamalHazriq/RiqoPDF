import pikepdf
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..engine.pages import parse_page_indices, parse_page_sequence
from ..pages import copy_pages
from ..storage import delete_job_dir, new_job_dir
from ..utils import require_pdf, save_pdf

router = APIRouter()


def parse_rotations(spec: str, expected: int) -> list[int]:
    try:
        turns = [int(part) for part in spec.split(",")]
    except ValueError:
        raise HTTPException(400, "rotations must be numbers, e.g. '0,90,0'") from None
    if len(turns) != expected:
        raise HTTPException(400, "rotations must list one value per page in order")
    if any(turn % 90 for turn in turns):
        raise HTTPException(400, "Each rotation must be a multiple of 90")
    return turns


@router.post("/organize-pdf")
def organize_pdf(
    file: UploadFile = File(...),
    delete_pages: str = Form(""),  # e.g. '2,4-5'
    # The exact pages to output, e.g. '3,1,2'. Leave a page out to delete it,
    # repeat it to duplicate it. Overrides delete_pages if set.
    order: str = Form(""),
    # Clockwise turn for each page listed in `order`, e.g. '0,90,0'.
    rotations: str = Form(""),
):
    require_pdf(file.filename)
    job_dir = new_job_dir()
    src = job_dir / "in.pdf"
    save_pdf(file, src)

    try:
        source = pikepdf.open(src)
        page_count = len(source.pages)

        if order:
            keep = parse_page_sequence(order, page_count)
            if not keep:
                raise HTTPException(400, "Keep at least one page")
        else:
            to_delete = set(parse_page_indices(delete_pages, page_count)) if delete_pages else set()
            keep = [i for i in range(page_count) if i not in to_delete]
            if not keep:
                raise HTTPException(400, "Cannot delete every page")

        result = copy_pages(source, keep)
        if rotations:
            turns = parse_rotations(rotations, len(keep))
            for page, turn in zip(result.pages, turns):
                page.rotate(turn, relative=True)

        out_path = job_dir / "organized.pdf"
        result.save(out_path)
    except HTTPException:
        delete_job_dir(job_dir)
        raise
    except Exception as exc:
        delete_job_dir(job_dir)
        raise HTTPException(400, f"Could not organize PDF: {exc}") from exc

    return FileResponse(
        out_path,
        media_type="application/pdf",
        filename="organized.pdf",
        background=BackgroundTask(delete_job_dir, job_dir),
    )
