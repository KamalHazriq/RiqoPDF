import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { samplePdf, seenText } from "./helpers";

// These run backend/app/engine in the browser. What each tool puts in its files
// is tested in backend/tests; this checks that the browser gets the same.
test.describe.configure({ mode: "parallel" });
test.slow(); // Python takes a few seconds to start on each page.

/** Nothing may leave the site, unless a test says so. */
let outside: string[];
test.beforeEach(({ page }) => {
  outside = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && !url.pathname.startsWith("/__nextjs") && url.port !== "3100") outside.push(url.pathname);
  });
});

async function choose(page: Page, tool: string, bytes: Uint8Array) {
  await page.goto(`/tools/${tool}`);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
}

async function finish(page: Page, button: string | RegExp): Promise<Uint8Array> {
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByText("Your file is ready")).toBeVisible({ timeout: 60_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 10_000 }), page.getByRole("button", { name: /^Download report/ }).click()]);
  return new Uint8Array(await readFile(await download.path()));
}

async function tablePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Quarterly report", { x: 40, y: 350, size: 24, font });
  [["Region", "Orders"], ["North", "1,284"], ["South", "967"]].forEach((row, r) =>
    row.forEach((cell, c) => {
      page.drawRectangle({ x: 40 + c * 120, y: 280 - r * 24, width: 120, height: 24, borderColor: rgb(0, 0, 0), borderWidth: 1 });
      page.drawText(cell, { x: 46 + c * 120, y: 288 - r * 24, size: 11, font });
    }),
  );
  return doc.save();
}

/** The text of an Office file's main part. */
async function officeText(bytes: Uint8Array, part: RegExp): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const texts = await Promise.all(zip.file(part).map((file) => file.async("text")));
  return texts.join(" ").replace(/<[^>]+>/g, " ");
}

test("Word, Excel and PowerPoint, with nothing uploaded", async ({ page }) => {
  await choose(page, "pdf-to-word", await tablePdf());
  expect(await officeText(await finish(page, "Convert to Word"), /^word\/document\.xml$/)).toMatch(/Quarterly report[\s\S]*North[\s\S]*1,284/);
  await choose(page, "pdf-to-excel", await tablePdf());
  const sheet = await JSZip.loadAsync(await finish(page, /^Convert/));
  expect(await sheet.file("xl/worksheets/sheet1.xml")!.async("text")).toContain("<v>1284</v>");
  await choose(page, "pdf-to-powerpoint", await tablePdf());
  expect(await officeText(await finish(page, /^Convert/), /^ppt\/slides\/slide1\.xml$/)).toContain("Quarterly report");
  expect(outside).toEqual([]);
});

test("Compress, Redact, Repair, HTML and Markdown, with nothing uploaded", async ({ page }) => {
  await choose(page, "compress-pdf", await samplePdf());
  expect((await PDFDocument.load(await finish(page, "Compress PDF"))).getPageCount()).toBe(3);

  await choose(page, "redact-pdf", await tablePdf());
  await page.getByRole("textbox").first().fill("North");
  const redacted = await finish(page, /^Redact/);
  const left = (await seenText(redacted.buffer as ArrayBuffer)).map(({ text }) => text).join(" ");
  expect(left).toContain("South");
  expect(left).not.toContain("North");

  const damaged = await tablePdf();
  await choose(page, "repair-pdf", damaged.slice(0, damaged.length - 40)); // The index at the end is gone.
  expect((await PDFDocument.load(await finish(page, /^Repair/))).getPageCount()).toBe(1);

  await choose(page, "pdf-to-html", await tablePdf());
  expect(new TextDecoder().decode(await finish(page, /^Convert/))).toContain("<td>1,284</td>");
  await choose(page, "pdf-to-markdown", await tablePdf());
  expect(new TextDecoder().decode(await finish(page, /^Convert/))).toContain("| North | 1,284 |");
  expect(outside).toEqual([]);
});

test("problems with the file are explained, and don't suggest the server", async ({ page }) => {
  await choose(page, "redact-pdf", await tablePdf());
  await page.getByRole("textbox").first().fill("Zanzibar");
  await page.getByRole("button", { name: /^Redact/ }).click();
  await expect(page.getByText('No matches found for "Zanzibar"')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Use our server instead" })).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("the server is only used after asking", async ({ page }) => {
  await page.route("**/vendor/python/**", (route) => route.abort());
  await page.route("**/api/tools/pdf-to-markdown", (route) =>
    route.fulfill({
      body: "# From the server",
      headers: { "content-type": "text/markdown", "access-control-allow-origin": "*", "access-control-expose-headers": "*", "content-disposition": 'attachment; filename="converted.md"' },
    }),
  );
  await choose(page, "pdf-to-markdown", await tablePdf());
  await page.getByRole("button", { name: /^Convert/ }).click();
  await expect(page.getByText("Couldn't load this tool.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("The server deletes it right after processing.")).toBeVisible();
  expect(outside).toEqual([]);
  expect(new TextDecoder().decode(await finish(page, "Use our server instead"))).toBe("# From the server");
  expect(outside).toEqual(["/api/tools/pdf-to-markdown"]);
});
