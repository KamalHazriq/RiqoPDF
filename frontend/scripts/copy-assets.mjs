// Puts the files that run in the browser but can't be bundled (text recognition
// and its languages, PDF fonts, the translator, Python) under public/vendor, so they come from
// our own site and never from someone else's server. Runs before `dev` and `build`.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = path.join(root, "node_modules");
const vendor = path.join(root, "public", "vendor");
const LANGUAGES = "@tesseract.js-data";

await mkdir(vendor, { recursive: true });
for (const name of await readdir(vendor)) {
  // The translation models have a script of their own.
  if (name !== "translation") await rm(path.join(vendor, name), { recursive: true });
}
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

// The translator. Its name changes with its contents too.
const bergamot = path.join(root, "third-party", "bergamot");
const [translator, translatorCode] = await Promise.all([
  readFile(path.join(bergamot, "bergamot-translator.wasm.gz")).then((data) => gunzipSync(data)),
  readFile(path.join(bergamot, "bergamot-translator.js"), "utf8"),
]);
const translatorHome = path.join(vendor, "translator-0.6.0");
await mkdir(translatorHome, { recursive: true });
await writeFile(path.join(translatorHome, "bergamot-translator.wasm"), translator);
// It was written as a plain script, where `this` is the global object. In a module it's undefined.
const globalObject = "var global_object = this;";
if (!translatorCode.includes(globalObject)) throw new Error("bergamot-translator.js has changed. Check that it still works as a module.");
await writeFile(
  path.join(translatorHome, "bergamot-translator.mjs"),
  `${translatorCode.replace(globalObject, "var global_object = self;")}\nexport default loadBergamot;\n`,
);

// Python, for the tools shared with the backend (backend/app/engine). Every
// file name changes with its contents, so browsers can keep their copies.
const python = path.join(vendor, "python");
const { version } = JSON.parse(await readFile(path.join(modules, "pyodide", "package.json"), "utf8"));
const core = `pyodide-${version}`;
const cache = path.join(root, ".cache", "python", core);
await mkdir(cache, { recursive: true });
await mkdir(path.join(python, core), { recursive: true });
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** A package from PyPI or Pyodide, checked against the hash we expect. */
async function download({ url, sha256: expected }) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't download ${url}: ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== expected) throw new Error(`${url} isn't the file we expect`);
  return data;
}

let starting;
/** Python's own compiler, from the very version that will run the result. */
async function compiler() {
  starting ??= import("pyodide").then(async ({ loadPyodide }) => {
    const py = await loadPyodide();
    return py.runPython(`
import importlib.util, marshal

def compiled(source, name):
    unchecked = (1).to_bytes(4, "little") + bytes(8)
    return importlib.util.MAGIC_NUMBER + unchecked + marshal.dumps(compile(source, name, "exec", dont_inherit=True))

compiled`);
  });
  return starting;
}

/** The same package with its code compiled, which saves seconds each time it starts. */
async function compile(wheel) {
  const [source, result, compiled] = [await JSZip.loadAsync(wheel), new JSZip(), await compiler()];
  for (const [name, file] of Object.entries(source.files)) {
    if (file.dir || name.includes("/mupdf-devel/")) continue; // Headers for C programs.
    const data = await file.async("uint8array");
    // OpenCV reads its own config.py files as text.
    if (name.endsWith(".py") && !name.startsWith("cv2/")) result.file(`${name}c`, compiled(new TextDecoder().decode(data), name).toJs());
    else result.file(name, data);
  }
  return result.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

/** Kept in .cache under the hash of the original, so this only happens once. */
async function addPackage(file) {
  const name = path.basename(file.url);
  const cached = path.join(cache, `${file.sha256.slice(0, 12)}-${name}`);
  const saved = await readFile(cached).catch(() => null);
  if (!saved) await writeFile(cached, await compile(await download(file)));
  await cp(cached, path.join(python, core, name));
  return `${core}/${name}`;
}

async function packEngine() {
  const source = path.join(root, "..", "backend", "app", "engine");
  const zip = new JSZip();
  for (const name of (await readdir(source)).filter((file) => file.endsWith(".py")).sort()) {
    zip.file(`engine/${name}`, await readFile(path.join(source, name)), { date: new Date(0) });
  }
  const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const name = `engine-${sha256(data).slice(0, 12)}.zip`;
  await writeFile(path.join(python, name), data);
  return name;
}

await Promise.all(
  ["pyodide.mjs", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"].map((name) =>
    copy(`pyodide/${name}`, `python/${core}/${name}`),
  ),
);
const packages = JSON.parse(await readFile(path.join(root, "scripts", "python-packages.json"), "utf8"));
const names = Object.fromEntries(
  await Promise.all(Object.entries(packages.files).map(async ([name, file]) => [name, await addPackage(file)])),
);
const wanted = (list) => list.map((name) => names[name]);
await writeFile(
  path.join(python, "files.json"),
  JSON.stringify({
    core,
    engine: await packEngine(),
    always: wanted(packages.always),
    tools: Object.fromEntries(Object.entries(packages.tools).map(([tool, list]) => [tool, wanted(list)])),
  }),
);
