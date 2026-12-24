# RiqoPDF

A free, privacy-first PDF toolkit — "One place for every PDF task." See
`PROJECT_PROMPT.md` for the full product spec and `ARCHITECTURE.md` for the
system design. This repo currently implements:

- **Phase 1:** Merge (drag to reorder files before combining), Split,
  Compress (3 presets, plus a custom target-size mode that iteratively
  compresses until the file fits), Rotate, Organize (page previews: drag to
  reorder, rotate, duplicate, or delete), JPG→PDF, and PDF→JPG.
- **Phase 2:** Word/Excel/PowerPoint→PDF, PDF→Word/Excel/PowerPoint,
  PDF→HTML, PDF→Markdown.
- **Phase 3:** Watermark, Sign PDF, Redact PDF, PDF Forms, and a full
  visual **Edit PDF** (add text, highlights, rectangles, and images by
  clicking/dragging on the page — runs entirely in the browser).
- **Extras:** Protect PDF (AES-256), Unlock PDF, Crop PDF, Page Numbers.
- **OCR PDF:** scanned/image PDF → searchable PDF via Tesseract (English,
  Malay, Chinese, Japanese), run through `ocrmypdf`. CPU-only by design —
  see `SESSION_NOTES.md` for why a GPU OCR model wasn't used instead.

Every tool also:

- **Warns before it runs** if the file has something the tool would change:
  digital signatures, fillable fields, encryption, or fonts that aren't
  embedded. The check happens in the browser.
- **Never touches your original.** Results are named after it
  (`contract.pdf` → `contract-rotated.pdf`).
- **Offers a receipt**: a text file with the SHA-256 of the originals and the
  result. It's made on your device and stored nowhere.

Sign PDF places a picture of a signature. It's for low-stakes paperwork, not a
certified or qualified electronic signature.

PDF→PowerPoint rebuilds real, editable text boxes and preserves embedded
images at their original positions instead of flattening each page into
one picture per slide.

No database, no accounts — every request is upload → process → download,
with uploaded files deleted immediately after processing (and swept after
10 minutes as a safety net either way). Every route is rate-limited per IP
(`RATE_LIMIT` env var, defaults to `30/minute`) — `/api/health` is exempt
so uptime monitors don't trip it. Behind a reverse proxy (Render, Railway) the
client IP is taken from `X-Forwarded-For` — see the note in `backend/Dockerfile`.

## Local development

**Backend** (FastAPI):

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Compression uses Ghostscript when available on the system (`gs` on PATH);
otherwise it falls back to a PyMuPDF-based re-save with image downsampling.
Word/Excel/PowerPoint→PDF and PDF→HTML require LibreOffice
(`libreoffice-writer`, `libreoffice-calc`, `libreoffice-impress`) on PATH
as `soffice`; the reverse conversions (PDF→Word/Excel/PowerPoint,
PDF→Markdown) don't need it. OCR PDF requires `tesseract-ocr` (plus the
`eng`/`msa`/`chi-sim`/`jpn` language packs) and `qpdf` on PATH — see
`backend/Dockerfile` for exact package names.

**Tests** (backend):

```bash
cd backend
pip install -r requirements-dev.txt
pytest tests/ -v
```

`test_routes.py` exercises all 25 tool routes against real generated fixture files (PDFs,
docx/xlsx/pptx, images) via FastAPI's in-process `TestClient` — no server
needs to be running. Requires the same system binaries as local dev
(LibreOffice, Ghostscript, Tesseract, qpdf) for full coverage.
`test_output_contents.py` opens the results and checks what's inside: redacted
text and deleted pages are really gone, images survive compression, and so on.

**Tests** (frontend):

```bash
cd frontend
npx playwright install chromium
npx playwright test
```

Checks the browser-side engines on real PDFs, then runs Organize PDF from
upload to download in Chromium. The backend isn't needed.

CI (`.github/workflows/ci.yml`) runs these plus lint, type-check, the production
build, and dependency audits on every pull request; Dependabot opens weekly
update PRs.

See `SESSION_NOTES.md` for per-session decisions, technical debt, and
next steps.

**Frontend** (Next.js 15):

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. The frontend expects the backend at
`NEXT_PUBLIC_API_BASE` (defaults to `http://localhost:8000`).

## Live demo (GitHub Pages)

Pushing to `master` auto-deploys a static build to GitHub Pages via
`.github/workflows/deploy-pages.yml`:

**https://kamalhazriq.github.io/RiqoPDF/**

The site is live. On it there is no backend, so tools marked **“In your
browser”** run entirely on your device via pdf-lib: Merge, Split, Rotate, Organize,
JPG→PDF, Crop, Page Numbers, Edit PDF, and text Watermark. Files never leave
your machine for those tools. Backend-dependent tools (compression, office
conversion, OCR PDF, etc.) show a notice pointing to the Docker setup below —
see `DEPLOY.md` to host the backend too and light up all remaining tools on
the live site.

## Docker Compose

```bash
docker compose up --build
```

Frontend on http://localhost:3000, backend on http://localhost:8000.

## Roadmap

See "Development Roadmap" in `ARCHITECTURE.md` for Phase 4 (AI features —
summarizer, translate, chat-with-PDF — OCR shipped ahead of schedule via
Tesseract), the last non-AI "coming soon" tools (Compare PDF, PDF/A), and
technical debt in `SESSION_NOTES.md`.
