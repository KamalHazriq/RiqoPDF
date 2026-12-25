# RiqoPDF

A free, privacy-first PDF toolkit — "One place for every PDF task." See
`PROJECT_PROMPT.md` for the full product spec and `ARCHITECTURE.md` for the
system design.

## Tools

32 tools work today. **28 run entirely in your browser**, so those files never
leave your device (marked ●). The site is in English, Bahasa Indonesia, Bahasa
Melayu, Spanish, French, and Simplified Chinese.

- **Organize:** Merge ●, Split ● (by page, range, count, or file size),
  Organize ● (drag to reorder, rotate, duplicate, delete), Rotate ●, Crop ●
  (drag a box), Page Numbers ●.
- **Optimize:** Compress ● (presets, or an exact target size), Repair ●, PDF/A.
- **Convert from PDF:** Word ●, Excel ●, PowerPoint ●, JPG/PNG ●, HTML ●,
  Markdown ●. Tables stay tables and text stays editable. Scanned pages are read
  with OCR automatically.
- **Convert to PDF:** Word, Excel, PowerPoint, OpenDocument, RTF, text, CSV,
  images ●, and web pages ●. **Scan to PDF ●** flattens a phone photo of paper
  and removes the shadows.
- **Edit:** Edit PDF ● (text in any script, drawing, shapes, highlights,
  pictures, undo), Watermark ●, Redact ●, PDF Forms ● (fill in, or make a PDF
  fillable), Sign ● (draw, type, or upload), Compare ● (text changes, or pages
  laid over each other).
- **Security:** Protect ● (AES-256), Unlock ●.
- **OCR PDF ●:** 17 languages. Turns sideways pages upright.
- **Translate ●:** between 14 languages, and the pages keep their layout, tables,
  and pictures. **Summarize ●** picks out the key sentences, or lets the
  browser's own AI write the summary where there is one.

Most tools take many files at once and return a ZIP. Tools that place things on
a page show the page, and what you see is what's saved.

Every tool also:

- **Warns before it runs** if the file has something the tool would change:
  digital signatures, fillable fields, encryption, or fonts that aren't
  embedded. The check happens in the browser.
- **Passes its result on.** "Continue with" opens the result in another tool,
  without downloading and uploading it again.
- **Never touches your original.** Results are named after it
  (`contract.pdf` → `contract-rotated.pdf`).
- **Offers a receipt**: a text file with the SHA-256 of the originals and the
  result. It's made on your device and stored nowhere.

The site can be installed (Chrome, Edge, or "Add to Home Screen" on a phone).
An installed copy downloads the whole site, about 50 MB, so the browser tools also
work offline. OCR and Translate need a connection the first time you use a
language, because each one is a separate download.

Sign PDF places a picture of a signature. It's for low-stakes paperwork, not a
certified or qualified electronic signature.

No database, no accounts. The four tools that need the server (Office files to
PDF, and PDF/A) take files up to 100 MB: upload → process → download, with
uploaded files deleted immediately after processing (and swept after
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
PDF→Markdown) don't need it. OCR PDF requires `tesseract-ocr` with
its language packs, and `qpdf`, on PATH. Office conversions need the fonts too:
without them, layouts shift and Chinese or Japanese text disappears. See
`backend/Dockerfile` for exact package names.

**Tests** (backend):

```bash
cd backend
pip install -r requirements-dev.txt
pytest tests/ -v
```

`test_routes.py` exercises the tool routes against real generated fixture files (PDFs,
docx/xlsx/pptx, images) via FastAPI's in-process `TestClient` — no server
needs to be running. Requires the same system binaries as local dev
(LibreOffice, Ghostscript, Tesseract, qpdf) for full coverage.
`test_output_contents.py` opens the results and checks what's inside: redacted
text and deleted pages are really gone, images survive compression, and so on.
`test_conversions.py` does the same for the format converters.

**Tests** (frontend):

```bash
cd frontend
npx playwright install chromium
npx playwright test
```

Checks the browser-side engines on real PDFs, then drives the tool pages in
Chromium from upload to download. The backend isn't needed. The Translate tests
need `npm run translation-models en-ms`.

The offline support only exists in the static build, so it has its own run. It
also looks for texts that were never translated, on every page:

```bash
STATIC_EXPORT=1 NEXT_PUBLIC_BASE_PATH=/RiqoPDF npm run build
npx playwright test -c playwright.offline.config.ts
```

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

`npm run dev` and `npm run build` first copy the OCR languages, qpdf, and PDF.js
data from `node_modules` to `public/vendor`, and get Python and its PDF packages
for the browser (not in git). Translate also needs its language models, which are
a separate download because all of them together are about 600 MB:

```bash
npm run translation-models en-ms    # one direction
npm run translation-models          # everything
```

The interface is written in English in the code, and
`frontend/lib/i18n/languages/` has a file for each other language. A new text
goes in every one of them, and a test finds the ones you missed. See "Interface
languages" in `ARCHITECTURE.md`.

Open http://localhost:3000. The frontend expects the backend at
`NEXT_PUBLIC_API_BASE` (defaults to `http://localhost:8000`).

## Live demo (GitHub Pages)

Pushing to `master` auto-deploys a static build to GitHub Pages via
`.github/workflows/deploy-pages.yml`:

**https://kamalhazriq.github.io/RiqoPDF/**

Tools marked **“In your browser”** run entirely on your device. The rest use the
backend that `NEXT_PUBLIC_API_BASE` points to; without one, they show a notice
pointing to the Docker setup below. See `DEPLOY.md` to host the backend.

## Docker Compose

```bash
docker compose up --build
```

Frontend on http://localhost:3000, backend on http://localhost:8000.

## Roadmap

Every tool in the spec is built. See "Development Roadmap" in `ARCHITECTURE.md`,
and technical debt in `SESSION_NOTES.md`.

## License

Copyright (C) 2026 Kamal Hazriq. RiqoPDF is free software under version 3 of the
[GNU Affero General Public License](LICENSE), and comes without any warranty.
Anyone can use, change, and share it. If you put a changed version online, the
people who use it have to be able to get its source code too. The link at the
bottom of every page is there for that, so point it at your own copy
(`frontend/components/site-footer.tsx`).

## Other people's work in here

These keep their own licenses, which all fit with the AGPL.

PDF processing uses [PyMuPDF](https://github.com/pymupdf/PyMuPDF) (AGPL-3.0), in
the browser and on the server, and the server also uses Ghostscript (AGPL-3.0).
Translate uses Mozilla's [Bergamot](https://github.com/mozilla/translations)
engine and models (MPL-2.0), see `frontend/third-party/bergamot`. Reading scans
is done by [Tesseract](https://github.com/tesseract-ocr/tesseract) (Apache-2.0),
and Python in the browser by [Pyodide](https://pyodide.org) (MPL-2.0).
