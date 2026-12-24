import asyncio
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import CORS_ORIGINS, RATE_LIMIT
from .ratelimit import RateLimitMiddleware
from .routers import (
    compress,
    crop_pages,
    convert,
    forms,
    jpg_to_pdf,
    merge,
    ocr,
    organize,
    page_numbers,
    pdf_to_excel,
    pdf_to_html,
    pdf_to_jpg,
    pdf_to_markdown,
    pdf_to_powerpoint,
    pdf_to_word,
    pdfa,
    protect,
    redact,
    repair,
    rotate,
    sign,
    split,
    watermark,
)
from .storage import sweeper_loop


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(sweeper_loop())
    yield
    task.cancel()


# FastAPI can export traces if a server variable asks it to. This app never does.
NO_TELEMETRY = {"tracing": False, "metrics": False, "logs": False, "auto_configure": False}

app = FastAPI(title="RiqoPDF API", lifespan=lifespan, telemetry=NO_TELEMETRY)

# Middleware order matters: Starlette makes the LAST one added the outermost.
# Rate limiting is added first (inner) and CORS last (outer), so a 429 still
# passes back through CORS and carries Access-Control-Allow-Origin — without
# that, a browser reports an over-limit response as a generic network
# failure instead of letting the frontend read the "rate limit" message.
# /api/health is exempt so Render's own uptime pings can't trip the limiter.
app.add_middleware(RateLimitMiddleware, limit=RATE_LIMIT, exempt_paths=("/api/health",))
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
    # Browsers hide these from cross-origin JavaScript unless they're listed,
    # and the live site calls this API cross-origin.
    expose_headers=[
        "Content-Disposition",
        "X-Original-Size",
        "X-Compressed-Size",
        "X-Reduction-Percent",
        "X-Target-Met",
        "X-Recovered-Pages",
        "X-Redaction-Count",
        "X-Unchecked-Attachments",
        "X-Scanned-Pages",
        "Retry-After",
    ],
)

_job_lock = asyncio.Lock()


async def one_job_at_a_time():
    """Tool routes are plain `def`, so FastAPI runs them in worker threads and
    the server keeps answering (health checks included) during a long
    conversion. This keeps the tools themselves serial: PyMuPDF isn't
    thread-safe, and parallel LibreOffice runs would exhaust a small host."""
    async with _job_lock:
        yield


# scope="function" frees the lock before the response is sent, so a slow
# download doesn't hold up everyone else.
tools = APIRouter(prefix="/api/tools", dependencies=[Depends(one_job_at_a_time, scope="function")])

tools.include_router(merge.router, tags=["merge"])
tools.include_router(split.router, tags=["split"])
tools.include_router(compress.router, tags=["compress"])
tools.include_router(rotate.router, tags=["rotate"])
tools.include_router(organize.router, tags=["organize"])
tools.include_router(jpg_to_pdf.router, tags=["jpg-to-pdf"])
tools.include_router(pdf_to_jpg.router, tags=["pdf-to-jpg"])
tools.include_router(convert.router, tags=["convert"])
tools.include_router(pdf_to_html.router, tags=["pdf-to-html"])
tools.include_router(pdf_to_markdown.router, tags=["pdf-to-markdown"])
tools.include_router(pdf_to_word.router, tags=["pdf-to-word"])
tools.include_router(pdf_to_excel.router, tags=["pdf-to-excel"])
tools.include_router(pdf_to_powerpoint.router, tags=["pdf-to-powerpoint"])
tools.include_router(watermark.router, tags=["watermark"])
tools.include_router(redact.router, tags=["redact"])
tools.include_router(sign.router, tags=["sign"])
tools.include_router(forms.router, tags=["forms"])
tools.include_router(protect.router, tags=["protect"])
tools.include_router(crop_pages.router, tags=["crop"])
tools.include_router(page_numbers.router, tags=["page-numbers"])
tools.include_router(repair.router, tags=["repair"])
tools.include_router(ocr.router, tags=["ocr"])
tools.include_router(pdfa.router, tags=["pdfa"])

app.include_router(tools)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
