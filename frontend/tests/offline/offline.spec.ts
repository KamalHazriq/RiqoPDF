import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { samplePdf } from "../helpers";

async function choose(page: Page, bytes: Uint8Array) {
  await page.locator('input[type="file"]').first().setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
}

async function savedNames(page: Page): Promise<string[]> {
  return page.evaluate(async () => (await (await caches.open("riqopdf-app")).keys()).map(({ url }) => new URL(url).pathname));
}

test("an installed copy works without a connection, even for tools never opened before", async ({ page, context }) => {
  await page.goto("./");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /^\/RiqoPDF\/manifest\.webmanifest/);
  // What the page does when it runs as an installed app.
  const saved = await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    const answer = new Promise((resolve) => navigator.serviceWorker.addEventListener("message", ({ data }) => resolve(data), { once: true }));
    navigator.serviceWorker.startMessages();
    active!.postMessage("save-everything");
    return answer;
  });
  expect(saved).toBe("saved");

  await context.setOffline(true);
  await page.goto("tools/protect-pdf/");
  await choose(page, await samplePdf());
  await page.getByLabel("Password (at least 4 characters)").fill("secret");
  await page.getByLabel("Type it again").fill("secret");
  await page.getByRole("button", { name: "Protect PDF" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download report-protected.pdf" }).click()]);
  await expect(PDFDocument.load(await readFile(await download.path()))).rejects.toThrow(/encrypted/);

  await page.goto("tools/rotate-pdf/");
  await choose(page, await samplePdf());
  await expect(page.locator("main li img").first()).toBeVisible(); // Page previews need the PDF reader too.

  await page.goto("tools/compress-pdf/");
  await choose(page, await samplePdf());
  await page.getByRole("button", { name: "Compress PDF" }).click();
  await expect(page.getByText(/Couldn't reach the RiqoPDF server/)).toBeVisible();

  // Only the site's own files are kept, never a document.
  const names = await savedNames(page);
  expect(names.filter((name) => /report|\.pdf$|blob/.test(name))).toEqual([]);
  expect(names.every((name) => name.startsWith("/RiqoPDF/"))).toBe(true);
});

test("a new version replaces the old one as soon as there's a connection", async ({ page }) => {
  await page.goto("./");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const cache = await caches.open("riqopdf-app");
    await cache.put("/RiqoPDF/", new Response("<h1>Old version</h1>", { headers: { "content-type": "text/html" } }));
    await cache.put("/RiqoPDF/_next/static/old.js", new Response("old"));
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Every PDF tool");
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    const answer = new Promise((resolve) => navigator.serviceWorker.addEventListener("message", resolve, { once: true }));
    navigator.serviceWorker.startMessages();
    active!.postMessage("save-everything");
    await answer;
  });
  expect(await savedNames(page)).not.toContain("/RiqoPDF/_next/static/old.js");
});

test("the site still loads when the browser has no room for copies", async ({ page, context }) => {
  await page.goto("./");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.serviceWorkers()[0].evaluate(async () => {
    Cache.prototype.put = () => Promise.reject(new DOMException("No room", "QuotaExceededError"));
    await caches.delete("riqopdf-app");
  });
  const response = await page.goto("tools/merge-pdf/");
  expect(response!.fromServiceWorker()).toBe(true);
  await expect(page.getByRole("heading", { name: "Merge PDF" })).toBeVisible();
  expect(await savedNames(page)).toEqual([]);
});
