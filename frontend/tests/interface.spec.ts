import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { INTERFACE_LANGUAGES } from "../lib/i18n/translate";
import { samplePdf, seenText } from "./helpers";

const LANGUAGES = Object.keys(INTERFACE_LANGUAGES).filter((code) => code !== "en");
const textsIn = (code: string): Record<string, string> => JSON.parse(readFileSync(`lib/i18n/languages/${code}.json`, "utf8"));
const parts = (text: string) => [...new Set(text.match(/\{\d\}/g))].sort();

/** A one-pixel red picture. */
const RED_DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

test.describe("the interface in other languages", () => {
  test("every language has every text", () => {
    const english = Object.keys(textsIn("ms"));
    for (const code of LANGUAGES) {
      const texts = textsIn(code);
      expect(Object.keys(texts), code).toEqual(english);
      for (const [text, translation] of Object.entries(texts)) {
        expect(translation.trim(), `${code}: ${text}`).not.toBe("");
        // A translation can leave a part out, but can't use one that isn't there.
        expect(parts(text), `${code}: ${text}`).toEqual(expect.arrayContaining(parts(translation)));
      }
    }
  });

  test("starts in English, and remembers the language you pick", async ({ page }) => {
    await page.goto("/tools/merge-pdf");
    await expect(page.getByRole("heading", { name: "Merge PDF" })).toBeVisible();
    await page.getByLabel("Language").selectOption("fr");
    await expect(page.getByRole("heading", { name: "Fusionner des PDF" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Fusionner des PDF" })).toBeVisible();
    await page.getByLabel("Langue").selectOption("en");
    await expect(page.getByRole("heading", { name: "Merge PDF" })).toBeVisible();
  });

  test.describe("with a browser in Malay", () => {
    test.use({ locale: "ms-MY" });

    test("starts in Malay, but leaves the names of files alone", async ({ page }) => {
      await page.goto("/tools/merge-pdf");
      await expect(page.getByRole("heading", { name: "Gabungkan PDF" })).toBeVisible();
      await page.locator('input[type="file"]').first().setInputFiles({ name: "Page 5.pdf", mimeType: "application/pdf", buffer: Buffer.from(await samplePdf()) });
      await expect(page.getByText("Page 5.pdf", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /Page 5\.pdf/ }).first()).toBeVisible();
    });

    test("puts page numbers on the page in the language they're shown in", async ({ page }) => {
      await page.goto("/tools/page-numbers");
      await expect(page.getByRole("heading", { name: "Nombor Halaman" })).toBeVisible();
      const doc = await PDFDocument.create();
      for (let i = 0; i < 12; i++) doc.addPage([400, 400]);
      await page.locator('input[type="file"]').first().setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
      await page.getByLabel("Format").selectOption({ label: "Halaman 1 daripada 10" });
      await page.getByRole("button", { name: "Tambah nombor halaman" }).click();
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Muat turun report/ }).click()]);
      const texts = await seenText(new Uint8Array(await readFile(await file.path())).buffer);
      expect(texts.map(({ text }) => text)).toEqual(Array.from({ length: 12 }, (_, i) => `Halaman ${i + 1} daripada 12`));
    });
  });
});

test.describe("Web Page to PDF", () => {
  const HTML = `<!DOCTYPE html><html><head><title>Trip plan</title><link rel="stylesheet" href="Trip_files/look.css"></head>
    <body><h1>Trip plan</h1><img id="saved" src="Trip_files/dot.png?v=2"><img id="online" src="https://pictures.example/logo.png">
    <script>document.body.innerHTML = "The script ran"; parent.document.title = "Taken over"</script></body></html>`;

  const frame = (page: Page) => page.frameLocator("iframe");

  test("shows a saved page with its own files, without running it or going online", async ({ page }) => {
    const online: string[] = [];
    await page.route("https://pictures.example/**", (route) => {
      online.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: Buffer.from(RED_DOT, "base64") });
    });
    await page.goto("/tools/html-to-pdf");
    await page.locator('input[type="file"]').setInputFiles([
      { name: "Trip.html", mimeType: "text/html", buffer: Buffer.from(HTML) },
      { name: "look.css", mimeType: "text/css", buffer: Buffer.from("h1 { color: rgb(1, 2, 3); background: url(dot.png) }") },
      { name: "dot.png", mimeType: "image/png", buffer: Buffer.from(RED_DOT, "base64") },
    ]);
    const heading = frame(page).getByRole("heading", { name: "Trip plan" });
    await expect(heading).toHaveCSS("color", "rgb(1, 2, 3)");
    await expect(heading).toHaveCSS("background-image", /^url\("blob:/);
    const width = (id: string) => frame(page).locator(id).evaluate((img: HTMLImageElement) => img.naturalWidth);
    await expect.poll(() => width("#saved")).toBe(1);
    expect(await width("#online")).toBe(0);
    expect(online).toEqual([]);
    await expect(page).toHaveTitle("RiqoPDF");

    await page.getByLabel("Load pictures and styles from the internet").check();
    await expect.poll(() => width("#online")).toBe(1);
  });

  test("prints the page itself, under its own name", async ({ page }) => {
    await page.goto("/tools/html-to-pdf");
    await page.locator('input[type="file"]').setInputFiles({ name: "Trip.html", mimeType: "text/html", buffer: Buffer.from(HTML) });
    await expect(frame(page).getByRole("heading", { name: "Trip plan" })).toBeVisible();
    await page.evaluate(() => {
      const shown = document.querySelector("iframe")!.contentWindow!;
      shown.print = () => (document.documentElement.dataset.printed = `${document.title}: ${shown.document.querySelector("h1")!.textContent}`);
    });
    await page.getByRole("button", { name: "Save as PDF" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-printed", "Trip plan: Trip plan");
    await expect(page).toHaveTitle("RiqoPDF");
  });
});
