"""One route for each tool in app/engine. The site normally runs these in the
visitor's browser. The routes are for browsers that can't, and for the API."""

from pathlib import Path

from fastapi import APIRouter, Depends, File, Request, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..engine import TOOLS, prepare, run
from ..storage import cleaned_up_on_failure, delete_job_dir, new_job_dir
from ..text_layer import add_text_layer, parse_languages
from ..utils import require_pdf, save_upload

router = APIRouter()


async def _options(request: Request) -> dict[str, str]:
    return {name: value for name, value in (await request.form()).items() if isinstance(value, str)}


def _add_route(name: str) -> None:
    tool = TOOLS[name]

    def endpoint(file: UploadFile = File(...), options: dict[str, str] = Depends(_options)):
        require_pdf(file.filename)
        job_dir = new_job_dir()
        src, out = job_dir / "in.pdf", job_dir / tool.output
        save_upload(file, src)
        with cleaned_up_on_failure(job_dir, tool.action):
            languages = parse_languages(options.get("language", "eng"))
            if prepare(name, src):
                src = src.with_name("with-text.pdf")
                add_text_layer(job_dir / "in.pdf", src, languages)
            facts = run(name, src, out, {"title": Path(file.filename).stem, **options})
        return FileResponse(
            out,
            media_type=tool.media_type,
            filename=tool.output,
            headers=facts,
            background=BackgroundTask(delete_job_dir, job_dir),
        )

    router.post(f"/{name}", name=name)(endpoint)


for tool_name, tool in TOOLS.items():
    if tool.has_route:
        _add_route(tool_name)
