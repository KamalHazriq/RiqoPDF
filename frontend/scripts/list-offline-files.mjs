// Lists the files an installed copy keeps for use without a connection
// (public/sw.js reads it). Text recognition is left out: it's 40 MB, and the
// parts someone uses are kept when they use them.
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "out");
if (process.env.STATIC_EXPORT) {
  const files = (await readdir(out, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(out, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .filter((file) => !/^(404|sw\.js|offline\.json|vendor\/tesseract\/)/.test(file))
    // A page is asked for by its folder: "tools/sign-pdf/".
    .map((file) => file.replace(/(^|\/)index\.html$/, "$1"));
  await writeFile(path.join(out, "offline.json"), JSON.stringify(files));
}
