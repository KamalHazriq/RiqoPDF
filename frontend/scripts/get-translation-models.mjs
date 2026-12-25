// Puts Mozilla's translation models (MPL-2.0) under public/vendor/translation,
// so Translate PDF gets them from our own site. They add up to about 600 MB, so
// this is not part of `dev` or `build`. Name the pairs you want, or none for all:
//   npm run translation-models en-ms ms-en
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, ".cache", "translation");
const { source, models } = JSON.parse(await readFile(path.join(root, "scripts", "translation-models.json"), "utf8"));
await mkdir(cache, { recursive: true });

async function add(pair, type, file) {
  const name = `${type}-${file.sha256.slice(0, 12)}.gz`;
  const cached = path.join(cache, `${pair}-${name}`);
  let data = await readFile(cached).catch(() => null);
  if (!data) {
    const response = await fetch(`${source}/${file.path}`);
    if (!response.ok) throw new Error(`Couldn't download ${file.path}: ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(data).digest("hex") !== file.sha256) throw new Error(`${file.path} isn't the file we expect`);
    await writeFile(cached, data);
  }
  const home = path.join(root, "public", "vendor", "translation", pair);
  await mkdir(home, { recursive: true });
  await cp(cached, path.join(home, name));
}

const pairs = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(models);
for (const pair of pairs) {
  await Promise.all(Object.entries(models[pair]).map(([type, file]) => add(pair, type, file)));
  console.log(`Added ${pair}`);
}
