import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { SECRET, allStreams, drawn, pageWidths, samplePdf, signedPdf } from "./helpers";

test("organize a PDF from upload to download, without it leaving the browser", async ({ page }) => {
  const uploads: string[] = [];
  page.on("request", (request) => request.method() === "POST" && uploads.push(request.url()));

  await page.goto("/tools/organize-pdf");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await samplePdf()) });

  await expect(page.getByText("can't be edited in the new file")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^Page/ })).toHaveCount(3);
  await expect(page.locator('ol img[src^="data:image/png"]')).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Create PDF with 3 pages" })).toBeDisabled();

  await page.getByRole("button", { name: "Delete page 2" }).click();
  await page.locator("ol > li").nth(1).dragTo(page.locator("ol > li").nth(0));
  await expect(page.locator("ol > li").first()).toContainText("Page 3");
  await page.getByRole("button", { name: "Duplicate page 1" }).click();
  await page.getByRole("button", { name: "Create PDF with 3 pages" }).click();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download report-organized.pdf" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("report-organized.pdf");
  const bytes = await readFile(await download.path());
  expect(await pageWidths(bytes)).toEqual([103, 101, 101]);
  expect(await allStreams(bytes)).not.toContain(drawn(SECRET));

  await page.getByText("File fingerprint").click();
  const [receipt] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save receipt" }).click(),
  ]);
  const { createHash } = await import("node:crypto");
  expect(await readFile(await receipt.path(), "utf8")).toContain(createHash("sha256").update(bytes).digest("hex"));
  expect(uploads).toEqual([]);

  // Changing the arrangement retires the finished result.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Create PDF with 2 pages" })).toBeVisible();
});

test("deleting a range by number, with a clear message when it's wrong", async ({ page }) => {
  await page.goto("/tools/organize-pdf");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await samplePdf()) });
  await page.getByLabel("Delete pages").fill("2-9");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Page 9 is out of range (1-3)")).toBeVisible();
  await page.getByLabel("Delete pages").fill("1-2");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator("ol > li")).toHaveCount(1);
});

test("a finished result goes away when the file is swapped, and signed files get a warning", async ({ page }) => {
  await page.goto("/tools/rotate-pdf");
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "one.pdf", mimeType: "application/pdf", buffer: Buffer.from(await samplePdf()) });
  await expect(page.getByRole("button", { name: "Rotate PDF" })).toBeDisabled();
  await page.getByRole("button", { name: "Turn page 2 right" }).click();
  await page.getByRole("button", { name: "Rotate PDF" }).click();
  await expect(page.getByRole("button", { name: "Download one-rotated.pdf" })).toBeVisible();
  await input.setInputFiles({ name: "two.pdf", mimeType: "application/pdf", buffer: Buffer.from(await signedPdf()) });
  await expect(page.getByRole("button", { name: "Download one-rotated.pdf" })).toHaveCount(0);
  await expect(page.getByText("This PDF is digitally signed")).toBeVisible();
});
