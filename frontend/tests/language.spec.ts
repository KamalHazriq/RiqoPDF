import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { seenText } from "./helpers";

// Translate needs `npm run translation-models en-ms`.
test.describe.configure({ mode: "parallel" });
test.slow(); // Python takes a few seconds to start on each page.

let outside: string[];
test.beforeEach(({ page }) => {
  outside = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && !url.pathname.startsWith("/__nextjs") && url.port !== "3100") outside.push(url.href);
  });
});

const STORY = [
  ["The city supplied less drinking water this year than the year before.", "Repairs to old pipes in the harbour explain most of it."],
  ["Staff check a sample of the water meters by hand twice a year.", "Lunch is at noon on most days."],
  ["The council plans to replace more old water pipes in the city by 2028.", "Leaks waste drinking water every single day of the year."],
];

/** A page for each part, with a footer. */
async function storyPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  STORY.forEach((lines, i) => {
    const page = doc.addPage([500, 400]);
    lines.forEach((line, l) => page.drawText(line, { x: 40, y: 340 - l * 60, size: 12, font }));
    page.drawText(`City Water Works annual report, page ${i + 1} of 3`, { x: 40, y: 30, size: 9, font });
  });
  return doc.save();
}

async function choose(page: Page, tool: string, bytes: Uint8Array) {
  await page.goto(`/tools/${tool}`);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
}

const isReady = (page: Page) => expect(page.getByText("Your file is ready")).toBeVisible({ timeout: 60_000 });

async function download(page: Page): Promise<Uint8Array<ArrayBuffer>> {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 10_000 }), page.getByRole("button", { name: /^Download report/ }).click()]);
  return new Uint8Array(await readFile(await file.path()));
}

test("Translate finds the language and sends nothing anywhere", async ({ page }) => {
  await choose(page, "translate-pdf", await storyPdf());
  const run = page.getByRole("button", { name: "Translate PDF", exact: true });
  await expect(run).toBeDisabled();
  await page.getByLabel("To", { exact: true }).selectOption({ label: "Malay" });
  await run.click();
  await isReady(page);
  await expect(page.getByText("Translated from English by a computer.")).toBeVisible();
  const text = (await seenText((await download(page)).buffer)).map((seen) => seen.text).join(" ");
  expect(text).toMatch(/\bair\b/); // "Water"
  expect(text).toContain("2028");
  expect(text).not.toMatch(/drinking water|council/);
  expect(outside).toEqual([]);
});

test("Translate says so when the text already is in that language", async ({ page }) => {
  await choose(page, "translate-pdf", await storyPdf());
  await page.getByLabel("To", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Translate PDF", exact: true }).click();
  await expect(page.getByText("This PDF is already in English. Choose another language.")).toBeVisible({ timeout: 60_000 });
});

test("Translate explains a language that can't be downloaded", async ({ page }) => {
  await page.route("**/vendor/translation/**", (route) => route.abort());
  await choose(page, "translate-pdf", await storyPdf());
  await page.getByLabel("To", { exact: true }).selectOption("es");
  await page.getByRole("button", { name: "Translate PDF", exact: true }).click();
  await expect(page.getByText("Couldn't download the language. Check your connection and try again.")).toBeVisible({ timeout: 60_000 });
});

test("Summarize picks sentences from the document, with their pages", async ({ page }) => {
  await choose(page, "summarize-pdf", await storyPdf());
  await page.getByText("Short", { exact: true }).click();
  await page.getByRole("button", { name: "Summarize", exact: true }).click();
  await isReady(page);
  const points = new TextDecoder().decode(await download(page)).trim().split("\n\n");
  expect(points).toHaveLength(3);
  for (const point of points) {
    const [, sentence, number] = /^• (.*) \(page (\d)\)$/.exec(point)!;
    expect(STORY[Number(number) - 1]).toContain(sentence);
  }
  expect(points.join()).toContain("The city supplied less drinking water");
  expect(points.join()).not.toMatch(/Lunch|annual report/);
  await expect(page.getByText("These sentences are word for word from the document.")).toBeVisible();
  expect(outside).toEqual([]);
});

/** Stands in for the AI that some versions of Chrome and Edge have. */
function fakeAi(works: boolean) {
  const seen: string[] = [];
  Object.assign(window, {
    seen,
    Summarizer: {
      availability: async () => "available",
      create: async () => {
        if (!works) throw new Error("No room for the model");
        return {
          inputQuota: 200,
          measureInputUsage: async (text: string) => text.length,
          summarize: async (text: string) => {
            seen.push(text);
            return `* Point ${seen.length}`;
          },
          destroy() {},
        };
      },
    },
  });
}

test("Summarize can use the browser's own AI, a part at a time", async ({ page }) => {
  await page.addInitScript(fakeAi, true);
  await choose(page, "summarize-pdf", await storyPdf());
  await page.getByText("Written by your browser's AI").click();
  await page.getByRole("button", { name: "Summarize", exact: true }).click();
  await isReady(page);
  await expect(page.getByText("which can get things wrong")).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(2);
  expect(seen.every((text) => text.length <= 180)).toBe(true);
  expect(seen.join("\n")).toContain(STORY[2][1]);
  expect(new TextDecoder().decode(await download(page))).toContain(`Point ${seen.length}`);
});

test("Summarize offers the other way when the browser's AI fails", async ({ page }) => {
  await page.addInitScript(fakeAi, false);
  await choose(page, "summarize-pdf", await storyPdf());
  await page.getByText("Written by your browser's AI").click();
  await page.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(page.getByText("Choose “Key sentences” instead.")).toBeVisible({ timeout: 60_000 });
});
