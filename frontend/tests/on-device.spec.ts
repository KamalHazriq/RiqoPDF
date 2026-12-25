import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, degrees } from "pdf-lib";
import { LANGUAGES } from "../lib/languages";
import { samplePdf, seenText } from "./helpers";

/** Nothing here may send a file, or anything else, away from the site. */
let requests: string[];
test.beforeEach(({ page }) => {
  requests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/__nextjs")) return; // The dev server's own error reports.
    if (url.protocol.startsWith("http") && (request.method() !== "GET" || url.hostname !== "localhost")) requests.push(`${request.method()} ${url}`);
  });
});
test.afterEach(() => expect(requests).toEqual([]));

async function choose(page: Page, bytes: Uint8Array | ArrayBuffer, name = "report.pdf") {
  const buffer = Buffer.from(bytes as Uint8Array);
  await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "application/pdf", buffer });
}

async function save(page: Page, button: string | RegExp): Promise<Uint8Array> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  return new Uint8Array(await readFile(await download.path()));
}

/** A picture of these lines of text, on a page turned the way a scanner might leave it. */
async function scannedPdf(page: Page, lines: string[], turn: 0 | 90 | 180): Promise<Uint8Array> {
  const png = await page.evaluate(
    ([rows, angle]) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = angle % 180 ? [1400, 1000] : [1000, 1400];
      const context = canvas.getContext("2d")!;
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((angle * Math.PI) / 180);
      context.fillStyle = "black";
      rows.forEach((row, i) => {
        context.font = `${i ? 34 : 60}px Arial, sans-serif`;
        context.fillText(row, -400, -550 + i * 80);
      });
      return canvas.toDataURL("image/png").split(",")[1];
    },
    [lines, turn] as const,
  );
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  const [width, height] = [image.width / 2.5, image.height / 2.5];
  doc.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  return doc.save();
}

const LETTER = ["Quarterly report", "Revenue grew steadily this year.", "The board approved the budget.", "Orders rose in every region."];

for (const [name, turn] of [["upright", 0], ["sideways", 90], ["upside-down", 180]] as const) {
  test(`OCR reads an ${name} scan and leaves it upright`, async ({ page }) => {
    test.slow();
    await page.goto("/tools/ocr-pdf");
    await choose(page, await scannedPdf(page, LETTER, turn));
    await page.getByRole("button", { name: "Run OCR" }).click();
    const bytes = await (async () => {
      await expect(page.getByText("Your file is ready")).toBeVisible({ timeout: 60_000 });
      return save(page, "Download report-searchable.pdf");
    })();
    expect((await PDFDocument.load(bytes)).getPage(0).getRotation()).toEqual(degrees(turn && 360 - turn));
    const words = await seenText(bytes.buffer as ArrayBuffer);
    const read = words.map(({ text }) => text).join(" ").replace(/\s+/g, " ");
    for (const line of LETTER) expect(read).toContain(line);
    for (const { angle } of words.filter(({ text }) => text.trim())) expect(Math.round(angle) % 360).toBe(0);
  });
}

test("OCR says so when there is nothing to read", async ({ page }) => {
  await page.goto("/tools/ocr-pdf");
  await choose(page, await samplePdf());
  await page.getByRole("button", { name: "Run OCR" }).click();
  await expect(page.getByText(/already has text you can search/)).toBeVisible();
});

test("every OCR language is on the site", () => {
  for (const [code] of LANGUAGES) expect(existsSync(`public/vendor/tesseract/languages/${code}.traineddata.gz`), code).toBe(true);
});

test("protect, then unlock: the password is needed, and has to be right", async ({ page }) => {
  await page.goto("/tools/protect-pdf");
  await choose(page, await samplePdf());
  await page.getByLabel("Password (at least 4 characters)").fill("pässwörd 密码");
  await page.getByLabel("Type it again").fill("pässwörd 密码");
  await page.getByRole("button", { name: "Protect PDF" }).click();
  await expect(page.getByText("Continue with")).toHaveCount(0); // Nothing can open it now.
  const locked = await save(page, "Download report-protected.pdf");
  await expect(PDFDocument.load(locked)).rejects.toThrow(/encrypted/);

  await page.goto("/tools/unlock-pdf");
  await choose(page, locked, "locked.pdf");
  await page.getByRole("button", { name: "Unlock PDF" }).click();
  await expect(page.getByText("This PDF needs its password to open.")).toBeVisible();
  await page.getByLabel("Current password").fill("wrong");
  await page.getByRole("button", { name: "Unlock PDF" }).click();
  await expect(page.getByText("That isn't the right password for this file.")).toBeVisible();
  await page.getByLabel("Current password").fill("pässwörd 密码");
  await page.getByRole("button", { name: "Unlock PDF" }).click();
  const opened = await PDFDocument.load(await save(page, "Download locked-unlocked.pdf"));
  expect(opened.getPageCount()).toBe(3);
  expect(opened.getForm().getTextField("shared").getText()).toBe("typed");
});

test("PDF to JPG: pages at the chosen size, and the pictures inside", async ({ page }) => {
  await page.goto("/tools/pdf-to-jpg");
  await choose(page, await samplePdf());
  await page.getByLabel("Quality").selectOption("72");
  await page.getByRole("button", { name: "Convert to images" }).click();
  const zip = await JSZip.loadAsync(await save(page, "Download report-pages.zip"));
  expect(Object.keys(zip.files)).toEqual(["page_1.jpg", "page_2.jpg", "page_3.jpg"]);

  // One see-through picture, which has to stay see-through.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [40, 30];
    canvas.getContext("2d")!.fillRect(0, 0, 20, 30);
    return canvas.toDataURL("image/png");
  });
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]).drawImage(await doc.embedPng(png), { x: 10, y: 10, width: 100, height: 75 });
  await choose(page, await doc.save(), "logo.pdf");
  await page.getByText("The pictures inside", { exact: true }).click();
  await page.getByRole("button", { name: "Extract pictures" }).click();
  const picture = Buffer.from(await save(page, "Download logo-image-1.png")).toString("base64");
  const corners = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [image.width, image.height, context.getImageData(5, 5, 1, 1).data[3], context.getImageData(35, 5, 1, 1).data[3]];
  }, picture);
  expect(corners).toEqual([40, 30, 255, 0]);
});

test("a result goes straight into the next tool, once", async ({ page }) => {
  await page.goto("/tools/rotate-pdf");
  await choose(page, await samplePdf());
  await page.getByRole("button", { name: "All pages right" }).click();
  await page.getByRole("button", { name: "Rotate PDF" }).click();
  await page.getByRole("navigation", { name: "Continue with another tool" }).getByText("More tools").click();
  await page.getByRole("link", { name: "Page Numbers" }).click();
  await expect(page.getByRole("heading", { name: "Page Numbers" })).toBeVisible();
  await expect(page.getByText("report-rotated.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Add page numbers" }).click();
  const doc = await PDFDocument.load(await save(page, /^Download report-rotated-/));
  expect(doc.getPages().map((sheet) => sheet.getRotation().angle)).toEqual([90, 90, 90]);

  await page.getByRole("link", { name: "All tools" }).click();
  await page.getByRole("link", { name: /Crop PDF/ }).click();
  await expect(page.getByRole("heading", { name: "Crop PDF" })).toBeVisible();
  await expect(page.getByText("report-rotated.pdf")).toHaveCount(0);
});
