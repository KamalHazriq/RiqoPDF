# Session Notes

Running log of build sessions: decisions made, debt discovered, and what to
pick up next. Newest session first.

---

## Session 10 — 2026-12-25 · The gaps that were left

The owner asked for RiqoPDF to beat iLovePDF on what Session 9 still listed as
missing. Storing anything was ruled out again, which rules out signature requests.

### Changed
- **Compress, Redact, Repair, and every conversion from PDF run in the browser.**
  The backend's Python moved to `backend/app/engine/`, and the browser runs the same
  files with Pyodide. 28 of 32 tools are now on the device, so the sleeping
  server only matters for Office files to PDF, and PDF/A. The 100 MB limit is gone
  for the rest: 200 to 400 MB files worked.
- **Translate PDF** (`engine/translate.py`, `translate.ts`): 14 languages, any to
  any, with the layout kept. Mozilla's engine and models, on the device.
- **Summarize PDF** (`summarize.ts`): key sentences with their page numbers. In a
  browser with built-in AI, that can write it instead.
- **Web Page to PDF** (`web-page.ts`): prints an HTML file with the browser's own
  print window, and explains how to do it for a page on the web.
- **The interface in 6 languages** (`lib/i18n/`), picked from the browser's setting.
- **Hindi, Tamil, and Arabic can be copied** out of the PDFs we write
  (`engine/letters.py`). They used to come out as the wrong letters.
- **The installed site** takes files from the share menu and from "Open with".

### Fixed: live bug
- **A quick job could show "Processing" forever** although its file was ready: 6 of
  133 tries here. `AnimatePresence mode="wait"` loses track when a step ends while the
  one before it is still fading out. Steps in `process-flow.tsx` no longer fade out.

### Decisions
- **The models for Translate are on our own site.** Mozilla's server refuses
  browsers, and it would learn who translates what. It makes the site about 700 MB
  of the 1 GB that GitHub Pages allows.
- **No web address box.** A server that opens any address a visitor types is a way
  into private networks, and it can't see pages behind a login. The browser can.
- **JSX looks up the translations**, so the code stays readable English and a
  forgotten text shows up in English instead of as a key.
- **A saved web page is shown without its scripts**, and only loads things from
  other sites if you allow it.

### Known limits
- No native speaker has checked the interface translations.
- iLovePDF still has more interface languages, native apps, and signature requests.
- The browser's built-in AI was only tested with a stand-in.
- The receipt and the list of changes from Compare are saved in English.
- Changing the language starts the page again, so choose it before adding files.
- Sharing and "Open with" depend on the browser: Chrome and Edge have them.

### License
- The owner chose the AGPL (used here as "version 3 only"), the license PyMuPDF and
  Ghostscript already have. Every page links to the source code (`site-footer.tsx`).
  A new dependency has to have a license that fits with it.

### Package updates
Taken: every small update, framer-motion 14, pytest 9, and new major versions of five
GitHub actions. Left for later:
- **ocrmypdf 17 with pikepdf 10** (they need each other): refuses PDF/A for a file
  whose Chinese, Japanese, or Korean fonts aren't inside it, which works now.
- **pdfjs-dist 6**: `destroy()` is gone from documents and `render()` wants the
  canvas, so 8 files have to change, and every preview has to be checked.
- **typescript 7**: eslint-config-next only takes versions below 6.1.
- **eslint 10**: runs, but three of the plugins in eslint-config-next don't support it.

---

## Session 9 — 2026-12-25 · Closing the remaining gaps to iLovePDF

The owner asked for a comparison with iLovePDF and for RiqoPDF to come out ahead.
Compared published features and limits (ilovepdf.com, its pricing page, and its FAQ,
read 2026-12-25). Output quality was not compared side by side.

### Changed
- **OCR, Protect, Unlock, and PDF to JPG run in the browser** (`ocr.ts`,
  `encryption.ts`, `pdf-to-images.ts`). 17 of 29 tools now do. A two-page scan
  took about 6 seconds in English on a 4-core machine. The free server needed 49
  for two pages in two languages.
- **Scans going to Word, Excel, PowerPoint, HTML, or Markdown** are read in the
  browser first. If that fails, the server reads them as before.
- **PDFs that a scanner already made searchable** convert to real text now. They
  used to come out as pictures of pages (`text_layer.py`).
- **"Continue with"** takes a result to another tool (`handoff.ts`, in memory only).
- **Installable, and works offline** (`public/sw.js`, `offline-support.tsx`).
- **The server is woken when a tool that needs it opens** (`wakeServer`), so its
  half-minute start is mostly over by the time someone presses the button.

### Decisions
- **A browser tool never falls back to the server.** The badge promises the file
  stays on the device, so a failure shows an error instead.
- **OCR and qpdf files are served from our own site**, copied from `node_modules`
  by `scripts/copy-assets.mjs`. A CDN would learn who uses what.
- **The service worker asks the network first for pages**, and only trusts its
  copy of files whose name contains a hash. Nobody gets stuck on an old version.
- **Tesseract runs in page segmentation mode 3.** The library's default treats
  the page as one block of text and missed headings.

### Known limits
- The server's OCR, Protect, Unlock, and PDF to JPG routes still work, but the
  site doesn't call them.
- iLovePDF still has more: interface languages, native apps, signature
  requests, web address to PDF, AI tools (paid), and bigger free uploads for
  Compress and Redact.

---

## Session 8 — 2026-12-24 · Every tool against iLovePDF

The owner asked for every feature to be as good as iLovePDF or better. Ran each
tool on realistic documents (a report with tables and a chart, an invoice, a
scan, phone photos) and compared input with output by eye.

### Fixed: live bugs
- **Office → PDF lost Chinese and Japanese text and changed fonts.** The server
  image had no fonts at all. `backend/Dockerfile` now installs them.
- **Redacted text could survive in `/ActualText`**, the hidden copy some PDFs
  keep for screen readers. Redaction now clears it and checks for it.

### Changed
- **Conversions** rebuild tables, headings, lists, colors, links, and pictures.
  Excel gets real numbers and dates. Scanned pages are read with OCR first.
- **Placing things happens on the page.** Sign, Edit, Redact, Crop, and Forms
  share `page-stage.tsx`, `annotation-layer.tsx`, and `placed-box.tsx`. Watermark
  and Page Numbers have a live preview made by the same code that saves the file.
- **Text in any script** works in Edit, Sign, Watermark, and Page Numbers: what
  the built-in PDF fonts can't draw is saved as a sharp picture (`stamps.ts`).
- **Many files at once** (`batch.ts`), one at a time so the free server copes.
  It waits when the rate limit says so. One bad file doesn't stop the rest.
- **New tools:** Compare (`compare.ts`), Scan to PDF (`scan.ts`), PDF/A.
- Split by range, count, or size. OCR in 17 languages. More office file types.
- FastAPI's own telemetry hooks are switched off in `main.py`. They sent nothing
  by default, but a server variable could have turned them on.

### Decisions
- **Compare works on text or on pixels, not both at once.** A moved paragraph
  makes every pixel below it differ, so the text view is the default and the
  overlay is for scans and drawings.
- **PDF/A drops form fields**, because Ghostscript draws them onto the page. The
  tool says so before it runs.
- **PyMuPDF stays below 2.0**, which pulls in an AI layout package.

### Left out
- **AI Summarizer and Translate** need a paid language model key.
- **A web address to PDF** needs a browser on the server fetching any address
  a visitor types. Risky, and too heavy for the free plan.
- **Changing text that's already in a PDF.** Text can be covered and retyped.
- **Sending a file to others to sign.** It needs stored files (see Session 7).

### Known limits
- Merge and Split leave form fields uneditable. Organize only does when pages
  are deleted or repeated.
- Compare reads words in the order the PDF stores them, so two files made by
  different programs can show more changes than there are.
- Scan finds the paper best on a darker, plain surface. The corners can be
  dragged.

---

## Session 7 — 2026-12-24 · Gap check against an "iLovePDF Premium replacement" prompt

Compared the app with a build-from-scratch prompt for a local iLovePDF Premium
replacement, by running each requirement instead of reading for it. The tools
were all there. Several returned a 200 with a wrong or leaky file, which the
status-code-only tests couldn't see.

### Fixed: privacy
- **Deleted pages stayed in the file** (Organize and Split, browser and
  backend). Any link to a removed page, so any table of contents, pulled its
  content along. Browser: `lib/pdf-pages.ts` replaces pdf-lib's `copyPages`.
  Backend: `app/pages.py`, using pikepdf.
- **Redact only cleaned the page.** The text survived in bookmarks, comments,
  form fields, link targets, and metadata. `app/redaction.py` now covers those,
  then re-opens the result and returns a 422 instead of a file if any is left.

### Fixed: wrong output
- Custom-size Compress turned every image black or to noise: it stored JPEG
  data without setting the image's filter.
- Compress returned one blank page for a password-protected PDF, and could
  return a file bigger than the original.
- Organize's `order` was sorted before use, so reordering did nothing.
- Image watermarks ignored opacity. Long or rotated text watermarks could land
  off the page (browser) or not be drawn (backend).
- Rotate (backend) dropped form fields.

### Fixed: robustness
- Tool routes blocked the event loop, so `/api/health` hung during a
  conversion. They now run in worker threads, still one at a time: PyMuPDF
  isn't thread-safe and the free tier has little memory.
- A page range like `1-999999999999` could exhaust memory or freeze the tab.
- Missing LibreOffice or a timeout was a bare 500.
- Result headers weren't exposed cross-origin, so a one-page PDF→JPG from the
  live site was saved as `pages.zip`.
- Re-picking a file you'd just removed did nothing.

### Added from the prompt
- Visual Organize PDF: previews, drag or buttons, rotate, duplicate, undo.
- Warnings before a run (signatures, form fields, encryption, missing fonts).
- Result names based on the original, and an optional SHA-256 receipt.
- A low-stakes notice on Sign PDF.
- Frontend tests (Playwright), in CI. Closes part of debt #4.

### Deliberately not taken from the prompt
- **PostgreSQL, a stored file library, version history, expiry, backup, and an
  event log.** They need files to be kept. "Nothing is stored" is the product's
  main promise (`PRODUCT.md`). Asked the owner, who decided on 2026-12-24 to
  keep the app store-nothing.
- **Inviting signers and recording consent.** Needs email delivery, stored
  documents, and some form of identity.

### Known limits
- Merge, Split, and Organize still leave form fields uneditable in the result.
  Users are now told first.
- Text watermarks, page numbers, and Edit PDF only draw Latin text. Watermark
  and Page Numbers now say so.
- Redact can't read text inside images, and doesn't search attached files. The
  page says both.

---

## Session 6 — 2026-10-06 · Dependency/security sweep, rate-limiter rewrite, CI

Open-ended "scan, update, improve anything" pass. Started with a health scan
(audit, outdated, tests, lint, build) rather than guessing at features.

### What shipped
- **Frontend: critical `next` RCE advisories closed.** `next` 15.5.22 →
  15.5.27 (two critical advisories fixed in 15.5.24: unauthenticated RCE on
  Windows-hosted servers and via the Image Optimization API). Plus safe
  minor/patch bumps (react/react-dom 19.3, framer-motion, lucide-react,
  jszip, tailwind-merge, `@types/*`) and `npm audit fix` for the transitive
  ones. 14 findings (1 critical) → 7 (0 critical).
- **Backend: 4 packages with 144 combined advisories upgraded.** `pypdf`
  5.1 → 6.19 (85), `Pillow` 11.1 → 12.3 (33), `starlette` 0.41 → 1.7 via
  `fastapi` 0.115 → 0.142 (14), `python-multipart` 0.0.20 → 0.0.32 (12);
  `uvicorn` bumped alongside. `pip-audit` on `requirements.txt` is now
  clean. These all sit on the upload-parsing path of a public service.
  Proven from a clean venv: `pip install -r requirements-dev.txt`,
  `pip check` clean, 38/38 tests pass.
- **Rate limiter rewritten (`backend/app/ratelimit.py`) — the upgrade broke
  the old one silently.** `slowapi`'s middleware finds the matched route by
  walking `app.routes`; FastAPI 0.142 wraps included routers in opaque
  `_IncludedRouter` objects, so it found nothing and **stopped limiting
  entirely**. All 35 existing tests still passed because the suite
  deliberately disables the limiter. Caught only by probing the real app
  with `RATE_LIMIT=3/minute` on old vs new stack (`422,422,422,429,429` vs
  never-429). Replaced with a ~50-line pure-ASGI middleware on `limits`
  (slowapi's own engine; no route knowledge needed), dropped `slowapi`.
- **Two latent bugs fixed in the process:** (1) the limiter used to be the
  *outermost* middleware, so its 429s left without CORS headers and a
  browser would show them as "backend unreachable" instead of the friendly
  message — now CORS wraps the limiter; (2) CORS preflights (`OPTIONS`) no
  longer spend the budget.
- **3 new tests** for exactly those behaviours (limit enforced, `/health`
  exempt, 429 carries message + `Retry-After` + CORS header, preflight not
  counted), on a tiny dedicated app so the shared client's disabled limiter
  can't hide a regression again.
- **Client IP behind the host's proxy.** `backend/Dockerfile` now runs
  uvicorn with `--proxy-headers --forwarded-allow-ips='*'`. Uvicorn only
  trusts `X-Forwarded-For` from loopback by default, and Render/Railway's
  load balancer isn't loopback — so (inferred, not observed) every visitor
  was sharing one 30/min bucket. Verified the mechanism locally:
  `X-Forwarded-For: 1.1.1.1` is limited on its 3rd request while `2.2.2.2`
  is independent. Only safe because the container isn't directly reachable;
  commented in the Dockerfile.
- **CI (`.github/workflows/ci.yml`)** — lint + `tsc` + the exact Pages
  production build + `npm audit --omit=dev --audit-level=critical` for the
  frontend; real system deps (LibreOffice, Ghostscript, Tesseract, qpdf) +
  pytest + `pip-audit` on Python 3.12 (matches the Dockerfile) for the
  backend. Runs on PRs. Closes the "wire pytest into CI" follow-up.
- **Dependabot (`.github/dependabot.yml`)** — weekly grouped minor/patch PRs
  for npm and pip, monthly for Actions. The 85-advisory `pypdf` gap
  accumulated because nothing was watching.
- Browser smoke test after the bumps: homepage (26 tool cards), Merge
  (client-side, real download), Edit PDF (pdf.js renders text to canvas),
  zero console errors.

### Incidents worth remembering
- **A green test suite proved nothing about the rate limiter**, because the
  suite turns the limiter off to avoid self-throttling. Any safety feature
  that tests must disable needs its *own* test that exercises it enabled.
- **Sandbox again lacked system binaries** (`libreoffice-writer` etc.,
  Ghostscript, Tesseract, qpdf); `apt-get install` worked through the proxy.
  Without them `test_word_to_pdf` fails with a 400 that looks like a code
  bug — it isn't. CI installs the same set.
- `pip-audit -r requirements.txt` audits the *pinned* versions, not what's
  installed — it kept reporting the old versions until `requirements.txt`
  itself was edited.

### Not verified / needs a human
- **Render live behaviour.** Outbound to `onrender.com` is blocked from this
  sandbox; the new backend deps and the proxy-header change are verified
  locally and in a clean venv, not on the deployed service. Check
  `/api/health` and one real tool after the deploy, and confirm in Render's
  logs that client IPs differ.
- **Python 3.12 / Docker image** — tested on 3.11 locally; CI covers 3.12.
- **The first CI run** can only be observed on GitHub.

### Technical debt (updates)
- Remaining frontend `npm audit`: 7 findings, none fixable without a major.
  5 are `eslint-config-next`'s dev-only glob chain (npm's suggested "fix" is
  a downgrade to v14 — ignore); 2 (`next` moderate, `postcss` bundled inside
  `next`) need `next@16`. Production audit gate is set to `critical` for this
  reason; tighten it after the `next@16` upgrade.
- Newly noted: `framer-motion`/`pdfjs-dist`/`typescript`/`eslint` have
  newer majors (14 / 6 / 7 / 10) — all deliberately left; `pdfjs-dist@6`
  already proved broken in this app (Session 2).
- Still open: #4 client/server logic drift, #6 in-memory zip on huge
  splits, #8 Edit PDF resize handles/undo-redo.

### Tomorrow's first task
**Confirm the Render redeploy is healthy** (health check, one real tool,
distinct client IPs in logs), then take on the `next@16` upgrade in a
supervised session — it clears the remaining 2 real audit findings and lets
CI's audit gate tighten.

---

## Session 5 — 2026-08-02 · Rate limiting, backend test suite (autonomous pass)

Run without interactive check-ins per explicit instruction ("improve what
needs to be improved without my supervision") — scoped deliberately to
safe, well-tested, additive changes; nothing high-blast-radius (no
framework major-version bumps, no unverified interactive UI work) was
attempted without a human in the loop.

### What shipped
- **Rate limiting** (tech debt #2, open since Session 1): every route now
  has a per-IP budget via `slowapi` (`RATE_LIMIT` env var, defaults to
  `30/minute`), applied once as ASGI middleware with `default_limits` —
  no per-route decorators needed, so none of the 25 router files changed.
  `/api/health` is explicitly exempt so Render's own uptime pings can't
  trip it. Verified live: dropped the limit to `3/minute`, fired 5
  requests, got 200/200/200/429/429; health check stayed exempt even after
  the limit was exhausted.
- **Found and fixed a bug in my own rate-limiter integration before it
  shipped**: `SlowAPIMiddleware` answers over-limit requests directly at
  the ASGI level, *before* FastAPI's own exception-handler chain ever
  runs — so a `@app.exception_handler(RateLimitExceeded)` registered the
  normal FastAPI way is silently dead code for middleware-triggered limits
  (only relevant for the per-route `@limiter.limit(...)` decorator style,
  which this project doesn't use). Removed the dead handler; instead
  `frontend/lib/api.ts` now reads `body.error` as a fallback alongside
  `body.detail`, since slowapi's middleware responds with a different
  JSON shape than FastAPI's own `HTTPException`s do.
- **Backend pytest suite** (tech debt #3, open since Session 1):
  `backend/tests/` — one test per tool route (35 tests total) against real
  generated fixture files (PDFs, docx/xlsx/pptx, images), using FastAPI's
  in-process `TestClient`, no server needed. Covers the happy path for
  every route plus the validation/error paths worth locking in (wrong
  unlock password → 403, password-too-short → 400, custom-compress without
  a target → 400, redact with no match → 404, non-PDF upload → 400, OCR
  with an invalid language → 400). `backend/requirements-dev.txt` adds
  `pytest`+`httpx` without bloating the production Docker image (test deps
  are a separate file, never installed by `Dockerfile`). All 35 pass.
- **Caught and fixed a real interaction bug between the two new features
  before it caused flaky tests**: the pytest suite fires 35 requests
  through one shared `TestClient`, which slowapi sees as a single "IP" —
  without intervention this would have self-rate-limited the test suite
  into failures under the new 30/minute default. Fixed in
  `tests/conftest.py` by setting `RATE_LIMIT` to a very high value via
  `os.environ.setdefault(...)` *before* `app.main` (and therefore
  `app.config`) is imported, since the limiter reads it once at import time.
- Full regression after both changes: 26/26 backend routes still pass via
  the existing curl script, 35/35 pytest tests pass, `tsc`+production
  build both clean. Pushed, merged to `master`, both GitHub Pages and
  Render redeployed and spot-verified live.

### Deliberately not attempted (would need a human decision)
- **Edit PDF resize handles** (tech debt #8) — a real, previously-scoped
  gap, but implementing it meant more `onPointerDown/Move/Up`-driven drag
  interaction code, and this session (see Session 4's incidents) already
  hit hard limits verifying *any* drag/animation-dependent UI in this
  environment. Shipping unverified interactive code "without supervision"
  felt like the wrong trade — skipped rather than guessed at.
- **`next@16` major upgrade** to clear the last 2 npm-audit findings
  (flagged in Session 4, still open) — a breaking-change-eligible major
  bump across all 25 tool pages is exactly the kind of high-blast-radius
  change the "without supervision" framing shouldn't extend to.

### Technical debt (updates)
- ~~#2 no rate limiting~~ **Fixed this session.**
- ~~#3 no automated test suite~~ **Fixed this session** (backend only;
  frontend has none yet — see follow-up ideas).
- Carried over, still open: #4 (client/server logic drift risk — the 9
  browser-side engines have no shared fixtures against the backend routes
  they mirror; the new pytest suite doesn't cover this either, since it
  only exercises the backend), #6 (in-memory zip on large client-side
  splits), #8 (Edit PDF resize handles/undo-redo, see above), the 2
  remaining `npm audit` findings (see above).

### Follow-up ideas (carried over + new)
- A frontend test suite (or at least shared fixtures the client-side
  engines and backend routes both run against) would close tech debt #4 —
  right now only the backend has automated coverage.
- Wire the new pytest suite into CI (no GitHub Actions workflow runs it
  yet) — needs LibreOffice/Ghostscript/Tesseract/qpdf in the CI image,
  which is its own scoped piece of work, not done this session.
- Everything else carried over from Sessions 2–4 (Merge/progress-bar visual
  confirmation, Compare PDF, PDF/A, Phase 4 AI features, Edit PDF resize
  handles/undo-redo, `next@16`) is still open and unchanged.

### Tomorrow's first task
**Visually confirm Session 4's Merge PDF drag-reorder/thumbnails and the
progress bar** (still unverified — see Session 4's incidents), then decide
on Edit PDF resize handles and the `next@16` upgrade, both intentionally
left for a supervised session.

---

## Session 4 — 2026-08-02 · Merge reorder, custom-size compress, progress bar, tidy-ups

### What shipped
- **Merge PDF: drag-to-reorder with thumbnails.** Compared against the live
  iLovePDF site first — its "arrange" step is whole-file drag-and-drop with
  an optional page-1 cover thumbnail, not page-level. Matched that exactly:
  `Uploader` gained `sortable`/`thumbnails` props (`frontend/components/uploader.tsx`),
  using `framer-motion`'s `Reorder` (already a dependency, no new package)
  for the drag list and a new `frontend/lib/pdf-thumbnail.ts` (same
  `pdfjs-dist` pattern the shipped Edit PDF feature already uses) for the
  page-1 preview. No backend change needed — the merge engine already just
  merges `files` in array order, so reordering the array is the whole fix.
- **Compress PDF: custom target-size mode.** iLovePDF itself only has the
  same 3 presets RiqoPDF already had (extreme/recommended/low) — no
  competitor precedent for this, added anyway per explicit request.
  `backend/app/routers/compress.py` gained `compress_to_target()`: a
  9-step (dpi, jpeg-quality) ladder from best-quality to most-aggressive,
  first PyMuPDF pass under the requested `target_size_kb` wins; if none
  fit, returns the smallest achieved with `X-Target-Met: false` rather than
  erroring. Verified against a real 2.2MB image-heavy test PDF: 300KB
  target → 287KB actual; unreachable 1KB target → graceful `false` with
  best-effort output, not a failure.
- **Indeterminate progress bar, all 26 tools at once.** Added once in
  `ProcessFlow`'s "processing" stage (a sliding bar via `framer-motion`),
  so every tool page picked it up for free — matches what iLovePDF's own
  compress screen shows (an indeterminate animation, not a real percentage;
  a true percentage isn't obtainable from the current single-request
  upload→process→download model without a bigger job-polling redesign).
- **npm audit: 2 of 4 high-severity findings actually fixed.** `next`
  itself had two real high-severity issues (DoS + SSRF in Server Actions,
  GHSA-m99w-x7hq-7vfj / GHSA-89xv-2m56-2m9x) — patched via a safe non-breaking
  bump (`15.5.20` → `15.5.22`, same major); a transitive `brace-expansion`
  DoS in eslint tooling also patched. Left `postcss`/`sharp` alone: both are
  bundled *inside* `next`'s own tree, not our build path — `sharp` is dead
  code here (`images.unoptimized: true` disables Next's Image Optimization
  entirely) and our actual Tailwind postcss (`@tailwindcss/postcss` →
  `8.5.20`) is already past the vulnerable range. Fully clearing those two
  would need a `next@16` major bump — deliberately not done unilaterally,
  flagged instead.
- **Fixed `unlock-pdf`'s inconsistent cleanup** (tech debt #5, carried since
  Session 1): it deleted `job_dir` *before* raising the wrong-password
  `HTTPException`, then had a no-op `except HTTPException: raise` — every
  other router in this codebase (`organize.py` etc.) raises inline and lets
  the `except HTTPException:` clause do cleanup uniformly. Now matches.
  Verified with a real AES-256-encrypted test PDF: wrong password → clean
  403 JSON body (not a 500), correct password → 200.
- **Fixed `AnnotationView`'s narrowing workaround** (tech debt #7, carried
  since Session 2): the sequential `if (ann.type === ...) return` chain
  needed `ann.type === "image" ? ann.dataUrl : ""` because TypeScript
  wasn't narrowing cleanly across a discriminant (`ShapeAnnotation.type`)
  that's itself a union. Rewritten as a `switch (ann.type)` — narrows
  cleanly, no workaround, `tsc` confirms it's exhaustive with no fallback
  needed.
- Pushed to `claude/project-prompt-ramwlq`, merged to `master` via PR,
  redeployed both GitHub Pages and Render. All 26 backend routes re-verified
  with curl post-fix (26/26 pass), full production build clean.

### Incidents worth remembering
- **This session's Browser-pane preview genuinely cannot run anything that
  depends on `requestAnimationFrame`** — confirmed, not just suspected, via
  four independent reproductions: a direct double-rAF await timed out; a
  synchronous canvas `fillRect`+`toDataURL` worked instantly but `pdfjs`'s
  *async* `page.render().promise` hung forever (pdf.js's progressive
  render pipeline is rAF-scheduled internally); a synthetic
  pointerdown/pointermove/pointerup sequence meant to trigger
  `framer-motion`'s `Reorder` drag gesture hung the whole tool call; and
  polling the DOM in a tight loop while an infinite-`repeat` `framer-motion`
  `animate` was mounted also hung it. Single, non-looping interactions
  (one click, one DOM read) are fine; anything that needs a paint/compositing
  cycle to resolve is not verifiable here. This means: Merge PDF's
  thumbnails and drag-reorder, and any tool's progress-bar animation, are
  code-reviewed and pattern-matched against already-shipped working code,
  but **not visually confirmed this session** — worth a real click-through
  before fully trusting them.
- **New tabs opened via the browser tool's `tabs_create` have a `0×0`
  viewport** (`window.innerWidth/innerHeight` both `0`) until explicitly
  resized — this silently breaks anything geometry-dependent (element
  `getBoundingClientRect()`, drag-by-coordinate). The original/`seed` tab
  keeps its real size. Use `seed` (or call `resize_window` on a new tab)
  for anything that needs real layout.
- **A stray, unrelated `package-lock.json` in the Windows user's home
  directory** (`C:\Users\<user>\package-lock.json`, nothing to do with this
  repo) made Next.js dev server guess the wrong workspace root, which
  correlated with `ChunkLoadError`s for dynamically-imported chunks
  (`pdfjs-dist`) that legitimately existed on disk (verified via direct
  `curl`, HTTP 200) but that the client's webpack runtime couldn't resolve.
  Fixed by pinning `outputFileTracingRoot: process.cwd()` in
  `next.config.ts` — a real, permanent fix, not session-specific, since any
  dev machine with a stray parent-directory lockfile would hit the same
  thing.
- The dev server also silently died once (port no longer listening, no
  crash message surfaced) after a burst of Fast-Refresh rebuilds; a plain
  restart recovered it. Cause undetermined — possibly related to the above
  workspace-root confusion.
- `read_console_messages` on a tab that's been alive across many
  `navigate()` calls in one long session can return **stale, previously-seen
  errors** mixed in with (or instead of) current ones — don't trust a
  console error's presence/absence as proof about the *latest* action
  without cross-checking via a fresh tab or another signal (network log,
  DOM state).

### Technical debt (updates)
- ~~#5 `unlock-pdf` redundant exception ordering~~ **Fixed this session.**
- ~~#7 `AnnotationView` discriminated-union narrowing workaround~~ **Fixed
  this session.**
- New: 2 of the original 4 `npm audit` high-severity findings remain
  (`postcss`, `sharp`, both only reachable via `next`'s own internal
  dependency tree, not this app's actual code paths) — would need a
  `next@16` major-version bump to fully clear. Worth doing eventually, not
  urgent given the low real-world reachability here.
- Carried over, still open: #2 (rate limiting), #3 (no automated test
  suite), #4 (client/server logic drift risk), #6 (in-memory zip on large
  client-side splits — inherent to browser-only processing, not a quick
  fix), #8 (Edit PDF resize handles / undo-redo).

### Follow-up ideas (carried over + new)
- **Do a real visual pass on Merge PDF** (drag-reorder + thumbnails) and
  the progress bar in an actual browser, given this session's harness
  couldn't render/verify them — see Incidents above.
- Consider a `next@16` major upgrade to fully clear the remaining 2 npm
  audit findings — needs its own testing pass across all 25 tool pages
  given it's a breaking-change-eligible major bump.
- Everything else carried over from Sessions 2–3 (Compare PDF, PDF/A,
  Phase 4 AI features, Edit PDF resize handles/undo-redo) is still open
  and unchanged.

### Tomorrow's first task
**Open the live site and actually drag-reorder two files on Merge PDF, and
watch the progress bar animate on any tool** — this session shipped and
backend/type-verified everything but could not visually confirm the two
animation/canvas-dependent pieces due to a confirmed harness limitation
(no `requestAnimationFrame`). If both look right, move on to the `next@16`
upgrade or Compare PDF/PDF-A.

---

## Session 3 — 2026-07-25 · Local clone recovery, design system, OCR PDF

### What shipped
- **Local clone was stuck at the very first commit** (`f1e9d48`, before any
  real work landed) — a fresh `git clone` had apparently never been updated
  against `origin/master`. Fixed with `git fetch --all` + fast-forward;
  `claude/project-prompt-ramwlq` reset to `origin/master` per the working
  convention. No code was lost, just a stale local checkout.
- **Favicon confirmed** (it's the real logo — silver "riqo" wordmark, red
  flag accent, olive/yellow/blue block behind "q"/"o") and the browser tab
  title trimmed to plain "RiqoPDF" (was "RiqoPDF — Every PDF tool you need").
- **Impeccable design tool installed** (`npx impeccable install`) and run
  through its full `init` → `document` flow: `PRODUCT.md` and `DESIGN.md`
  now exist at the repo root, plus `.impeccable/design.json`. Chosen
  direction: "The Friendly Workbench" — warmer/rounder than a strict Linear
  look, soft resting shadow on every card (not just hover), one accent color
  (**Riqo Blue**, `#004cc0`, sampled directly from the logo's "o" ring —
  extracted via a small hand-rolled PNG pixel-sampler since neither Python
  nor Node had an image lib installed) plus the pre-existing local-signal
  green kept **exclusively** for the "In your browser" badge (never mixed
  with the brand accent — see DESIGN.md's "Green Means Local" rule).
  Implemented across `globals.css` tokens, `Button`, `Card`, `ToolCard`,
  `ThemeToggle`, `Uploader`, `ProcessFlow`, and the homepage hero.
- **OCR PDF shipped** (`backend/app/routers/ocr.py`, `frontend/app/tools/ocr-pdf/`)
  using Tesseract via `ocrmypdf`, not a GPU vision-language model — see
  "Decision: OCR model choice" below. Supports the spec's four languages
  (English, Malay, Chinese, Japanese). Catalog entry flipped from
  "coming-soon" to "available".
- **All 26 backend tool routes verified end-to-end with curl** against
  generated test files (PDFs, docx/xlsx/pptx, jpg) — installed LibreOffice,
  Ghostscript, Tesseract, and qpdf locally via `scoop` to make this possible
  on Windows (see incidents below for two real bugs this surfaced and fixed).
  A clean production `npm run build` also passes. Pushed to
  `claude/project-prompt-ramwlq` (force-pushed over the stale remote tip,
  whose one extra commit was already merged into `master` as #7 — the
  documented, expected reset pattern for this branch, not a data-loss risk).

### Decision: OCR model choice
Considered `lightonai/LightOnOCR-2-1B` (a strong, modern VLM-based OCR
model) but rejected it for this deployment: Render's free tier has **no
GPU**, and a 1B-parameter vision-language model would be unusably slow (or
OOM) on free-tier CPU/RAM. Tesseract (via `ocrmypdf`, which also handles the
"embed an invisible searchable text layer over the original scan" part
correctly, including skip-if-already-has-text and encrypted-PDF detection)
is CPU-only and matches what the original `PROJECT_PROMPT.md` spec asked
for. Revisit LightOnOCR only if the backend ever moves to a GPU-backed host.

### Incidents worth remembering
- **Tailwind v4's shadow-composition CSS treats the bare keyword `none` as
  an invalid item inside its internal `--tw-shadow` chain.** Setting
  `--shadow-resting: none;` in `.dark` silently made the *entire* `box-shadow`
  declaration fail at compute time (CSS drops the whole property when any
  one item in a var-composed list is invalid) — dark mode kept showing the
  light-mode shadow. Fixed by using `0 0 #0000` (a real, invisible,
  zero-value shadow) instead of the keyword. If a custom `--shadow-*` token
  needs a "none" state and gets fed into any Tailwind arbitrary
  `shadow-[var(--x)]` utility, always use `0 0 #0000`, never `none`.
- **This sandbox's Browser-pane preview does not composite/paint frames**
  (screenshots time out with "the Browser pane is not displayed"). Custom
  CSS *property values* (`getComputedStyle(...).getPropertyValue('--x')`)
  read reliably regardless, but *final painted* longhand values (computed
  `box-shadow`, `border-color`) gave inconsistent/contradictory readings
  across repeated identical tests — almost certainly because paint-only
  style recalculation is throttled/skipped for a non-visible tab, not a
  real cross-browser bug. Trust custom-property-level checks and contrast
  math in this environment; don't trust repeated box-shadow/border-color
  snapshots as proof either way. A real screenshot or the user's own eyes
  are the only way to fully close the loop on visual (not token-level) design
  verification here.
- `npm --prefix <path-with-spaces>` fails on Windows when invoked through
  this harness's `preview_start` (`'C:\Program' is not recognized...` even
  though the space was in a *different* part of the path than "Program
  Files" — likely npm.cmd's own install path). Fixed by using the Windows
  8.3 short path (`C:\Users\KAMALH~1\...`, obtainable via
  `(New-Object -ComObject Scripting.FileSystemObject).GetFolder(path).ShortPath`
  in PowerShell) in `.claude/launch.json`'s `runtimeArgs`.
- `preview_start`/`.claude/launch.json` resolve relative to the **fixed
  primary working directory** for the whole Claude Code session, not
  wherever `Bash`/`cd` last pointed. A `launch.json` written inside the
  RiqoPDF repo itself was silently ignored; the entry had to go into the
  primary directory's own `.claude/launch.json` instead (using an absolute
  `--prefix` path to point at RiqoPDF's frontend).
- Frontend `node_modules` had never been installed in this fresh clone
  (`npm run dev` failed with `'next' is not recognized`) — plain `npm install`
  fixed it. `npm audit` reports 3 high-severity vulnerabilities, not yet
  triaged (new tech debt item below).
- **Real bug: `office.py`'s LibreOffice profile flag was a malformed
  `file://` URI on Windows** — built as `f"file://{profile_dir}"` where
  `profile_dir` is a raw Windows path (`C:\Users\...`), producing
  `file://C:\Users\...` (two slashes, backslashes). Windows then tries to
  resolve `C:` as a network hostname, hanging `soffice` indefinitely (no
  error, no timeout from LibreOffice itself — it just sits there consuming
  ~225MB RAM forever). Confirmed by testing with the default profile (no
  `-env:UserInstallation` override at all), which converted in 20s. Fixed
  with `profile_dir.as_uri()` (Python's correct, cross-platform way to build
  a `file://` URI from a path) — this was silently wrong on Linux too
  (`file://` + POSIX path happens to parse correctly by luck since POSIX
  paths start with `/`, giving three slashes total, but it was never
  actually using the *correct* API for it).
- **Real bug: `ocrmypdf==16.10.0` calls the now-renamed
  `pikepdf.Pdf.check()` method**, which pip resolved to the newest
  `pikepdf` (10.10.0, where it's `check_pdf_syntax()` instead) since
  `ocrmypdf`'s own dependency metadata doesn't pin an upper bound. This
  would break OCR PDF identically on the Render deploy, not just locally —
  pinned `pikepdf==9.5.2` (last version with `.check()`) in
  `requirements.txt`.
- Separately on this Windows dev box (not a code bug, just a local-setup
  gotcha worth remembering): scoop's `tesseract` and `tesseract-languages`
  packages install to two different folders, and `tesseract-languages`
  lacks the `configs`/`tessconfigs` directories Tesseract needs for
  `hocr`/`txt` output formats — copying the four `.traineddata` files into
  `tesseract`'s own `tessdata/` (alongside its `configs`/`tessconfigs`) and
  pointing `TESSDATA_PREFIX` there was the fix. Not relevant to the Docker
  deploy, whose `apt` packages install everything to one place correctly.

### Technical debt (new)
9. **npm audit reports 3 high-severity vulnerabilities** in frontend
   dependencies — not triaged this session, should be checked with
   `npm audit fix` (or manually, if fix requires a breaking upgrade) before
   the next deploy.
10. ~~OCR PDF has no local runtime verification~~ **Resolved this session**
    — verified end-to-end with a real scan-like test PDF, producing an
    actual searchable text layer (checked via `page.get_text()`).
11. Carried over from Session 1: #2 (rate limiting), #3 (no automated test
    suite), #4 (client/server logic drift risk), #5 (`unlock-pdf` redundant
    exception ordering), #6 (in-memory zip on large splits). Carried over
    from Session 2: #7 (`AnnotationView` discriminated-union narrowing),
    #8 (Edit PDF resize handles / undo-redo).

### Follow-up ideas (carried over + new)
- Triage the 3 `npm audit` high-severity vulnerabilities.
- Everything else carried over from Session 2 (drag-to-reorder pages,
  client-side PDF→JPG, Compare PDF, PDF/A, Phase 4 AI features, Edit PDF
  resize handles/undo-redo) is still open and unchanged.

### Tomorrow's first task
**Triage the `npm audit` high-severity findings**, then redeploy the Render
backend (it needs the `office.py` URI fix, the `pikepdf==9.5.2` pin, and
the new `ocr.py` router — none of that is live yet) and confirm OCR PDF and
the office conversions still work against the real deploy, not just this
local Windows box. Alternatively, if design feedback comes back from the
owner's own visual check of the new "Friendly Workbench" system, start
there instead.

---

## Session 2 — 2026-07-21 · Backend live, PDF editor, PowerPoint fix

### What shipped
- **Backend deployed to Render** (free tier) at
  https://riqopdf-backend.onrender.com, confirmed working end-to-end by the
  repo owner on the live site (Compress PDF succeeded after a cold-start
  wait). `CORS_ORIGINS` and the `NEXT_PUBLIC_API_BASE` repo variable are
  both set. All 24 backend tools are now reachable from
  https://kamalhazriq.github.io/RiqoPDF/, not just the 8 browser-only ones.
- **PDF to PowerPoint fixed** — it previously rasterized each page into one
  full-slide image (text became an unselectable picture, a real complaint).
  `backend/app/routers/pdf_to_powerpoint.py` now rebuilds each page from
  PyMuPDF's per-line text layout into real, editable pptx text boxes (font
  size + color preserved), and separately embeds the page's actual images
  at their original bbox — no more full-page rasterization. Verified with
  python-pptx that output shapes are `TEXTBOX`, not `PICTURE`.
- **Edit PDF shipped** — a genuine client-side visual editor, the one
  deliberately-deferred piece from Session 1. `pdfjs-dist` renders each
  page to a `<canvas>`; an absolutely-positioned overlay div handles
  click/drag placement of text, rectangles, highlights, and images
  (percentage-of-page geometry, top-left origin); `pdf-lib` bakes
  everything into the real PDF on export (flipping to bottom-left origin).
  Runs entirely in the browser — added to the 8 browser-only tools (now 9).
  This is the one tool that breaks from the rest of the app's
  numeric-input convention by design, since "editor" means WYSIWYG.

### Incidents worth remembering
- **`pdfjs-dist@6.1.200`'s bundled worker silently failed to render** —
  threw `this[#methodPromises].getOrInsertComputed is not a function`, a
  brand-new JS engine method not yet reliably available, even in a recent
  Chromium build. The canvas stayed blank with no visible error unless you
  checked the console. **Pinned to `pdfjs-dist@4.10.38`** (mature, widely
  deployed) and it rendered correctly first try. Lesson: don't reach for
  the newest major of a rendering/engine-adjacent library without an
  actual render test — a clean `npm install` and build both succeeded
  while the feature was completely broken.
- **This sandbox cannot make outbound requests to arbitrary external
  domains at all** — `curl`, `WebFetch`, and a full Playwright browser all
  failed identically (403 / `ERR_TUNNEL_CONNECTION_FAILED`) against both
  `kamalhazriq.github.io` and `riqopdf-backend.onrender.com`. Could not
  verify the live Render integration directly; had to ask the repo owner
  to test in their own browser and report back. Workarounds that did
  work from inside the sandbox: rebuilding the frontend locally with the
  exact env vars CI uses and grepping the bundle for the baked-in value;
  serving a static export locally via a `<root>/RiqoPDF/...` symlink
  structure so `basePath` matches (serving from bare root 404s every JS
  asset and looks exactly like a broken file-upload bug if you don't
  check the console — burned real time on this before finding the cause).
- **The container restarted mid-session and silently reset the git
  working tree to a stale commit** — missing two already-merged PRs
  worth of changes (the `local` catalog field, CORS env var, etc.). First
  symptom was a confusing TypeScript error ("`local` does not exist on
  type `Tool`") that looked like this session's own new code was wrong,
  when the actual cause was the branch base being behind `origin/master`.
  Fixed with `git stash -u`, `git checkout -B <branch> origin/master`,
  `git stash pop` (one expected conflict in `tools-catalog.ts`, resolved
  by keeping master's content and re-applying just the one intended
  line). Lesson: if a change you're sure you made isn't in the working
  tree, check `git log` / `git diff origin/master` before assuming the
  new code is the problem.
- Wrote a full handover prompt (mid-session, before the restart) meant
  for a fresh session with no memory of this one — worth reusing that
  pattern for any future long-running session, restart or not.

### Technical debt (carried over, still open)
See Session 1 for the full list. #2 (rate limiting), #3 (no automated
test suite), #4 (client/server logic drift risk), #5 (`unlock-pdf`
redundant exception ordering), #6 (in-memory zip on large splits) are
all still open. New item:
7. **`AnnotationView` in `pdf-editor.tsx` has a slightly awkward
   discriminated-union narrowing workaround** (`ann.type === "image" ?
   ann.dataUrl : ""` instead of clean exhaustive narrowing) — TypeScript
   wasn't narrowing `ShapeAnnotation | ImageAnnotation` correctly across
   sequential early-return `if` checks on a union where one member's
   `type` field is itself a union (`"rectangle" | "highlight"`). Works
   correctly at runtime, just not the prettiest; a `switch` on
   `ann.type` would likely narrow cleaner if revisited.
8. **Edit PDF has no resize handles** — image/rectangle/highlight
   annotations are placed and moved but not resized after creation
   (rectangles/highlights get their size from the initial drag; images
   get a fixed default size). No undo, no multi-select, no page-rotation
   awareness. Scoped this way deliberately to ship a working v1; revisit
   if users want more control.

### Follow-up ideas (carried over + new)
- Drag-to-reorder page thumbnails for Merge/Organize (spec asks for it).
- PDF→JPG in the browser via pdf.js (drops another backend dependency) —
  now that pdfjs-dist is already a dependency for the editor, this is
  cheaper to add than it was in Session 1.
- Compare PDF (PyMuPDF, no new deps) and PDF/A (Ghostscript) — the last
  two non-AI "coming soon" tiles.
- Phase 4: OCR (Tesseract: eng/msa/chi/jpn per spec), AI summarizer/
  translate/chat — needs an LLM key and is the natural point to introduce
  a database + auth.
- Edit PDF resize handles + undo/redo (see tech debt #8).

### Tomorrow's first task
**Add resize handles to Edit PDF's image/rectangle/highlight annotations**
(tech debt #8) — the most-requested-feeling gap in the just-shipped
editor, and a bounded, well-scoped piece of work (drag a corner handle,
update `wPct`/`hPct` the same way move-drag already updates `xPct`/`yPct`).
Alternatively, if the product priority has shifted, Compare PDF is the
next fastest pure-backend win with no new dependencies.

---

## Session 1 — 2026-07-20 · From prompt to live site

### What shipped
- Full Phase 1–3 implementation plus extras: **24 working tools** (see
  `README.md` for the list), Next.js 15 frontend + FastAPI backend,
  Docker Compose, `ARCHITECTURE.md`.
- **GitHub Pages deployment, live at
  https://kamalhazriq.github.io/RiqoPDF/** — the frontend static-exports,
  and 8 tools run entirely in the browser via pdf-lib/JSZip (no server,
  files never leave the device). Tool cards carry an "In your browser"
  badge; backend-only tools show a clear notice on the static site.

### Architectural decisions (and why)
1. **No database** (per the prompt's addendum). Every request is
   upload → process → download; job dirs live in temp storage and are
   deleted after the response, with a 10-minute TTL sweeper as backstop.
   Revisit when Phase 4 (AI/auth/limits) starts.
2. **One FastAPI service, one router per tool.** Microservice split
   deferred until a tool actually needs independent scaling; the router
   boundary keeps that door open.
3. **Two conversion code paths.** Office→PDF and PDF→HTML go through
   headless LibreOffice (each call gets its own `UserInstallation`
   profile so concurrent conversions don't collide). PDF→Office does
   *not* — LibreOffice's headless PDF import can't reflow text — so those
   rebuild the target format from PyMuPDF-extracted text/tables/page
   images (python-docx / openpyxl / python-pptx).
4. **Compression is Ghostscript-first with a PyMuPDF fallback**, so the
   feature works even without the system binary installed.
5. **Browser-side engines mirror the backend contract.** Client
   implementations receive the same FormData the backend route would and
   return a `Response` with the same headers, so tool pages needed zero
   changes. Engines return `null` to fall through to the backend (e.g.
   image watermark). This satisfied the prompt's "prefer browser-side
   processing" privacy requirement almost for free.
6. **Numeric/percentage placement instead of a visual canvas** for sign,
   forms, crop, watermark — consistent with page-range specs used
   elsewhere; a drag-and-drop canvas editor is deliberately deferred.
7. **Redaction is true removal** (PyMuPDF redaction annotations), verified
   by re-extracting text — not a cosmetic black box.

### Incidents worth remembering
- **GitHub Actions `startup_failure` on every run** — even `echo ok` and
  GitHub's own Pages pipeline. Root cause was account-level (billing/
  verification), not the workflow; fixed by the owner, after which the
  same workflow deployed cleanly. Diagnostic shortcut for next time: a
  minimal smoke workflow separates "my YAML is bad" from "the account is
  blocked" in one run.
- Sandbox LibreOffice was missing Writer/Calc/Impress components
  (`libreoffice-core` only) — conversions fail with "source file could not
  be loaded" until they're installed. The backend Dockerfile installs them
  explicitly.
- PyMuPDF `insert_textbox`/`insert_image` only accept 90° rotation steps;
  the watermark UI constrains rotation accordingly.

### Technical debt
1. ~~CORS origin hardcoded~~ **Fixed same session**: `CORS_ORIGINS` env var
   (comma-separated) in `backend/app/config.py`, defaults to
   `http://localhost:3000` for local dev.
2. **No rate limiting / abuse protection** on the backend (100 MB upload
   cap exists, nothing else).
3. **No automated test suite.** Everything was verified by curl +
   Playwright during development, but none of it is committed as CI-run
   tests. A pytest suite hitting each router with fixture PDFs would be
   cheap and high-value.
4. **Client/server drift risk**: the 8 browser engines duplicate backend
   logic (page-spec parsing, validation). A shared test fixture set would
   catch divergence.
5. `unlock-pdf` router has a redundant `except HTTPException: raise`
   before the general handler ordering — harmless but worth a tidy.
6. Split "every page" builds the zip in memory client-side; very large
   PDFs could spike memory in the browser.

### Follow-up ideas
- Drag-to-reorder page thumbnails for Merge/Organize (spec asks for it).
- PDF→JPG in the browser via pdf.js (drops another backend dependency).
- Compare PDF (PyMuPDF, no new deps) and PDF/A (Ghostscript) — the last
  two non-AI "coming soon" tiles.
- Phase 4: OCR (Tesseract: eng/msa/chi/jpn per spec), AI summarizer/
  translate/chat — needs an LLM key and is the natural point to introduce
  a database + auth.
- ~~Deploy the backend~~ **Prepped same session, not completed** — see below.

### Backend deploy: prepped, blocked on account access
Everything code-side is ready for a one-click backend deploy
(`DEPLOY.md`, `render.yaml`, `railway.json`, env-configurable CORS,
`$PORT` support in `backend/Dockerfile`, and a `NEXT_PUBLIC_API_BASE`
repo variable already wired into `deploy-pages.yml`). What's *not* done:
actually creating a Render or Railway account and clicking deploy — that
requires the repo owner's credentials, which the agent doesn't have and
can't create. No Render/Railway MCP connector was available in this
session either.

### Tomorrow's first task
**Follow `DEPLOY.md`**: create a Render (or Railway) account, connect the
repo, deploy `riqopdf-backend` (~5 min, mostly LibreOffice install time),
then set the `NEXT_PUBLIC_API_BASE` repository variable (Settings → Secrets
and variables → Actions → Variables) to the resulting URL and re-run the
Pages workflow. Verify with `curl <url>/api/health` and by running Compress
PDF on the live site. This is the single remaining step to make all 24
tools live — everything else is done.
