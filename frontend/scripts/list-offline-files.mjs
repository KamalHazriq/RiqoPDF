// Lists the files an installed copy keeps for use without a connection
// (public/sw.js reads it): the ones to save up front, and the ones that are only
// kept once someone uses them. Those are text recognition and translation, which
// are big and come in many languages.
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "out");
if (process.env.STATIC_EXPORT) {
  const files = (await readdir(out, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(out, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .filter((file) => !/^(404|sw\.js|offline\.json)/.test(file))
    // A page is asked for by its folder: "tools/sign-pdf/".
    .map((file) => file.replace(/(^|\/)index\.html$/, "$1"));
  const isOptional = (file) => /^vendor\/(tesseract|translation)\//.test(file);
  const list = { save: files.filter((file) => !isOptional(file)), keep: files.filter(isOptional) };
  await writeFile(path.join(out, "offline.json"), JSON.stringify(list));
}
