import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from "pdf-lib";
import { uniqueNames } from "../lib/batch";
import { readForm } from "../lib/form-filler";
import { findPersonalData } from "../lib/personal-data";
import { blankPage, samplePdf, seenText } from "./helpers";

interface Upload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

async function upload(source: File | Uint8Array, name = "report.pdf"): Promise<Upload> {
  const bytes = source instanceof File ? new Uint8Array(await source.arrayBuffer()) : source;
  return { name, mimeType: "application/pdf", buffer: Buffer.from(bytes) };
}

async function letter(...lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 500]);
  lines.forEach((line, i) => page.drawText(line, { x: 40, y: 440 - i * 30, size: 14, font }));
  return doc.save();
}

async function save(page: Page, button: string | RegExp): Promise<ArrayBuffer> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  return (await readFile(await download.path())).buffer.slice(0) as ArrayBuffer;
}

/** The pictures in the file, not counting the grey masks that hold their transparency. */
async function pictures(bytes: ArrayBuffer): Promise<{ width: number; height: number }[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.context
    .enumerateIndirectObjects()
    .filter((entry): entry is [(typeof entry)[0], PDFRawStream] => entry[1] instanceof PDFRawStream && entry[1].dict.get(PDFName.of("Subtype")) === PDFName.of("Image") && entry[1].dict.get(PDFName.of("ColorSpace")) !== PDFName.of("DeviceGray"))
    .map(([, { dict }]) => ({ width: Number(String(dict.get(PDFName.of("Width")))), height: Number(String(dict.get(PDFName.of("Height")))) }));
}

test("edit: click, type, undo, and the text is saved where it was placed", async ({ page }) => {
  await page.goto("/tools/edit-pdf");
  await page.locator('input[type="file"]').first().setInputFiles(await upload(await blankPage(90)));
  const sheet = page.getByTestId("page-overlay");
  await expect(sheet).toBeVisible();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  const { width, height } = (await sheet.boundingBox())!;
  await sheet.click({ position: { x: width * 0.2, y: height * 0.3 } });
  await page.keyboard.type("Hello there");
  await page.keyboard.press("Escape");
  // An empty box that's left again disappears.
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await sheet.click({ position: { x: width * 0.2, y: height * 0.6 } });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: /^Text:/ })).toHaveCount(1);

  await page.getByRole("button", { name: "Rectangle" }).focus();
  await page.keyboard.press("Enter"); // Without a mouse, it goes in the middle.
  const rectangle = page.getByRole("group", { name: /^Rectangle/ });
  await rectangle.focus();
  await page.keyboard.press("Delete");
  await expect(rectangle).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(rectangle).toHaveCount(1);

  await page.getByRole("button", { name: "Save edited PDF" }).click();
  const [text, ...rest] = await seenText(await save(page, "Download report-edited.pdf"));
  expect(rest).toEqual([]);
  expect(text).toMatchObject({ text: "Hello there", angle: 0 });
  expect(Math.abs(text.x - 60)).toBeLessThan(1.5);
  expect(Math.abs(text.y - (120 + 14 * 0.93))).toBeLessThan(1.5);
});

test("edit: text in other scripts is saved as a picture instead of failing", async ({ page }) => {
  await page.goto("/tools/edit-pdf");
  await page.locator('input[type="file"]').first().setInputFiles(await upload(await blankPage()));
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.getByTestId("page-overlay").click();
  await page.keyboard.type("机密 مرحبا");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save edited PDF" }).click();
  expect(await pictures(await save(page, /^Download/))).toHaveLength(1);
});

test("sign: type a signature, place it, move it by keyboard, put it on every page", async ({ page }) => {
  const uploads: string[] = [];
  page.on("request", (request) => request.method() === "POST" && uploads.push(request.url()));
  await page.goto("/tools/sign-pdf");
  await page.locator('input[type="file"]').first().setInputFiles(await upload(await samplePdf()));
  await page.getByText("Type", { exact: true }).click();
  await page.getByLabel("Your name or initials").fill("Ada Lovelace");
  await page.getByRole("button", { name: "Place on page 1" }).click();
  const signature = page.getByRole("group", { name: /^Picture/ });
  const before = (await signature.boundingBox())!;
  await signature.press("ArrowLeft");
  await expect.poll(async () => (await signature.boundingBox())!.x).toBeLessThan(before.x);
  await page.getByRole("button", { name: "Put on every page" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(signature).toHaveCount(1);
  await page.getByRole("button", { name: "Sign PDF" }).click();
  const signed = await save(page, "Download report-signed.pdf");
  expect(await pictures(signed)).toHaveLength(1); // One picture, used three times.
  const doc = await PDFDocument.load(signed);
  for (const sheet of doc.getPages()) expect(String(sheet.node.Resources()!.get(PDFName.of("XObject")))).toMatch(/Image/);
  expect(uploads).toEqual([]);
});

test("forms: make a PDF fillable, then fill it in", async ({ page }) => {
  await page.goto("/tools/pdf-forms");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles(await upload(await blankPage()));
  await page.getByRole("button", { name: "Text box" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Full name");
  await page.getByRole("button", { name: "Checkbox" }).click();
  await page.getByRole("button", { name: "Create fillable PDF" }).click();
  const form = await save(page, "Download report-form.pdf");
  await input.setInputFiles(await upload(new Uint8Array(form), "form.pdf"));
  await page.getByLabel("Full name").fill("Ada");
  await page.getByLabel("Checkbox 1").check();
  await page.getByRole("button", { name: "Save filled form" }).click();
  const filled = await save(page, "Download form-filled.pdf");
  expect(readForm(await PDFDocument.load(filled)).values).toEqual({ "Full name": "Ada", "Checkbox 1": true });
});

test("compare: lists what changed and marks it on both pages", async ({ page }) => {
  await page.goto("/tools/compare-pdf");
  const inputs = page.locator('input[type="file"]');
  await inputs.nth(0).setInputFiles(await upload(await letter("The price is 100 dollars", "Paid in full"), "old.pdf"));
  await inputs.nth(1).setInputFiles(await upload(await letter("The price is 250 dollars", "Paid in full", "Thank you"), "new.pdf"));
  const changes = page.getByRole("region", { name: "Changes" }).getByRole("listitem");
  await expect(changes).toHaveCount(2);
  await expect(changes.nth(0)).toContainText("100 250");
  await expect(changes.nth(1)).toContainText("Thank you");
  await expect(page.locator(".bg-red-300")).toHaveCount(1);
  await expect(page.locator(".bg-blue-300")).toHaveCount(3);
  // The mark sits on the word itself.
  const mark = (await page.locator(".bg-red-300").boundingBox())!;
  const sheet = (await page.getByTestId("page-overlay").first().boundingBox())!;
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const start = 40 + font.widthOfTextAtSize("The price is ", 14);
  expect(Math.abs(((mark.x - sheet.x) / sheet.width) * 400 - start)).toBeLessThan(3);
  const report = Buffer.from(await save(page, "Save list")).toString();
  expect(report).toContain("- 100");
  expect(report).toContain("+ 250");

  await inputs.nth(1).setInputFiles(await upload(await blankPage(), "scan.pdf"));
  await expect(page.getByRole("img", { name: /both versions/ })).toBeVisible();
  await page.getByText("Changes in the text").click();
  await expect(page.getByText(/new version has no text to compare/)).toBeVisible();
});

test("scan: finds the paper in a photo and flattens it onto an A4 page", async ({ page }) => {
  await page.goto("/tools/scan-to-pdf");
  // A slanted sheet with one black block, on a dark desk.
  const photo = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [900, 1200];
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#4a3626";
    context.fillRect(0, 0, 900, 1200);
    context.fillStyle = "#d8d4c8";
    context.beginPath();
    for (const [x, y] of [[180, 160], [760, 220], [800, 1050], [120, 1000]]) context.lineTo(x, y);
    context.fill();
    context.fillStyle = "#111";
    context.fillRect(350, 500, 80, 60);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Photos").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(photo, "base64") });
  const corner = page.getByRole("button", { name: /^Top left corner/ });
  await expect(corner).toBeVisible();
  const [left, top] = await corner.evaluate((element) => [parseFloat(element.style.left), parseFloat(element.style.top)]);
  expect(Math.abs(left - 20)).toBeLessThan(2);
  expect(Math.abs(top - 13.3)).toBeLessThan(2);
  await page.getByRole("button", { name: "Create PDF with 1 page" }).click();
  const pdf = await save(page, "Download scan.pdf");
  expect((await PDFDocument.load(pdf)).getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
  const [picture] = await pictures(pdf);
  expect(picture.height / picture.width).toBeCloseTo(Math.SQRT2, 1);
});

test("many files: one result each, one bad file doesn't stop the rest, and a busy server is waited for", async ({ page }) => {
  const calls: string[] = [];
  const cors = { "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Disposition, Retry-After" };
  await page.route("**/api/tools/pdf-to-word", async (route) => {
    const name = /filename="([^"]+)"/.exec(route.request().postDataBuffer()!.toString("latin1"))![1];
    calls.push(name);
    if (name === "bad.pdf") return route.fulfill({ status: 400, json: { detail: "Could not read this PDF" }, headers: cors });
    if (calls.filter((call) => call === "busy.pdf").length === 1 && name === "busy.pdf") {
      return route.fulfill({ status: 429, json: { error: "Too many requests" }, headers: { ...cors, "retry-after": "1" } });
    }
    return route.fulfill({ body: `converted ${name}`, headers: { ...cors, "content-disposition": 'attachment; filename="converted.docx"' } });
  });
  await page.goto("/tools/pdf-to-word");
  const pdf = await samplePdf();
  await page.locator('input[type="file"]').setInputFiles([
    await upload(pdf, "a.pdf"),
    await upload(pdf, "bad.pdf"),
    await upload(pdf, "busy.pdf"),
    { name: "photo.png", mimeType: "image/png", buffer: Buffer.from("x") },
  ]);
  await expect(page.getByText("One file was skipped")).toBeVisible();
  await page.getByRole("button", { name: "Convert to Word (3 files)" }).click();
  await expect(page.getByText("2 of 3 files are ready")).toBeVisible();
  await expect(page.getByText("bad.pdf: Could not read this PDF")).toBeVisible();
  expect(calls).toEqual(["a.pdf", "bad.pdf", "busy.pdf", "busy.pdf"]);
  const zip = await JSZip.loadAsync(await save(page, "Download all"));
  expect(Object.keys(zip.files)).toEqual(["a.docx", "busy.docx"]);
  expect(await zip.file("busy.docx")!.async("string")).toBe("converted busy.pdf");
});

test("redact: sends the typed text, picked suggestions and drawn areas", async ({ page }) => {
  let sent = "";
  await page.route("**/api/tools/redact-pdf", (route) => {
    sent = route.request().postDataBuffer()!.toString("utf8");
    return route.fulfill({ body: "x", headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "X-Redaction-Count", "x-redaction-count": "3" } });
  });
  await page.goto("/tools/redact-pdf");
  await page.locator('input[type="file"]').setInputFiles(await upload(await letter("Write to ada@example.com", "or call +60 12-345 6789")));
  await page.getByLabel("Text to remove").fill("Ada Lovelace");
  await page.getByText("ada@example.com").click();
  const sheet = page.getByTestId("page-overlay");
  const { width, height } = (await sheet.boundingBox())!;
  await sheet.hover({ position: { x: width * 0.5, y: height * 0.5 } });
  await page.mouse.down();
  await sheet.hover({ position: { x: width * 0.75, y: height * 0.6 } });
  await page.mouse.up();
  await expect(page.getByText("1 marked")).toBeVisible();
  await page.getByRole("button", { name: "Redact PDF" }).click();
  await expect(page.getByText("Removed from 3 places")).toBeVisible();
  expect(sent).toMatch(/name="search_text"\r\n\r\nAda Lovelace\r?\nada@example.com\r\n/);
  const [area] = JSON.parse(/name="areas"\r\n\r\n(.*?)\r\n/.exec(sent)![1]);
  expect(area).toMatchObject({ page: 1, x: expect.closeTo(50, 0), y: expect.closeTo(50, 0), width: expect.closeTo(25, 0), height: expect.closeTo(10, 0) });
});

test("private data is recognised, and ordinary numbers aren't", () => {
  const found = findPersonalData(
    "ada@example.com, 4111 1111 1111 1111, 900101-14-5678, 123-45-6789, GB82 WEST 1234 5698 7654 32, +60 12-345 6789. Order 1234567890123, 1,182,561.25, 2024-2025, 12.4%",
  );
  expect(found.map(({ kind, text }) => [kind, text])).toEqual([
    ["Email", "ada@example.com"],
    ["Card number", "4111 1111 1111 1111"],
    ["IC number", "900101-14-5678"],
    ["US Social Security number", "123-45-6789"],
    ["Bank account (IBAN)", "GB82 WEST 1234 5698 7654 32"],
    ["Phone", "+60 12-345 6789"],
  ]);
});

test("files with the same name don't replace each other in a ZIP", () => {
  expect(uniqueNames(["a.pdf", "A.pdf", "b.pdf", "a.pdf"])).toEqual(["a.pdf", "A (2).pdf", "b.pdf", "a (3).pdf"]);
});
