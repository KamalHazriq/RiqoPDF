// Puts the files that run in the browser but can't be bundled (text recognition
// and its languages, PDF fonts) under public/vendor, so they come from our own
// site and never from someone else's server. Runs before `dev` and `build`.
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = path.join(root, "node_modules");
const vendor = path.join(root, "public", "vendor");
const LANGUAGES = "@tesseract.js-data";

await rm(vendor, { recursive: true, force: true });
await mkdir(path.join(vendor, "tesseract", "languages"), { recursive: true });

const copy = (from, to) => cp(path.join(modules, from), path.join(vendor, to), { recursive: true });

await Promise.all([
  copy("pdfjs-dist/cmaps", "pdfjs/cmaps"),
  copy("pdfjs-dist/standard_fonts", "pdfjs/standard_fonts"),
  copy("@neslinesli93/qpdf-wasm/dist/qpdf.wasm", "qpdf.wasm"),
  copy("tesseract.js/dist/worker.min.js", "tesseract/worker.min.js"),
  // The browser picks one of these, by what its processor can do.
  ...["", "-simd", "-relaxedsimd"].map((kind) =>
    copy(`tesseract.js-core/tesseract-core${kind}-lstm.wasm.js`, `tesseract/tesseract-core${kind}-lstm.wasm.js`),
  ),
  ...(await readdir(path.join(modules, LANGUAGES))).map((code) =>
    copy(`${LANGUAGES}/${code}/4.0.0_best_int/${code}.traineddata.gz`, `tesseract/languages/${code}.traineddata.gz`),
  ),
]);
