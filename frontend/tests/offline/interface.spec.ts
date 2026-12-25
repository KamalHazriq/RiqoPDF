import { readFileSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";
import { ALL_TOOLS } from "../../lib/tools-catalog";

test.describe.configure({ mode: "parallel" });

const PAGES = ["", "open/", ...ALL_TOOLS.map(({ slug }) => `tools/${slug}/`)];
const GROUPS = 4;
const TEXTS: Record<string, string> = JSON.parse(readFileSync("lib/i18n/languages/ms.json", "utf8"));

/** Everything a page says, apart from what's marked as not to be translated. */
async function textsOn(browser: Browser, locale: string, baseURL: string, pages: string[]): Promise<Map<string, string[]>> {
  const context = await browser.newContext({ locale, baseURL, viewport: { width: 390, height: 844 } }); // As on a phone.
  const page = await context.newPage();
  const found = new Map<string, string[]>();
  for (const path of pages) {
    await page.goto(`./${path}`);
    await page.waitForFunction((lang) => document.documentElement.lang === lang && !document.documentElement.classList.contains("changing-language"), locale);
    const { texts, tooWide } = await page.evaluate(() => {
      const texts: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const element = walker.currentNode.parentElement!;
        if (!element.closest('script, style, [translate="no"]')) texts.push(walker.currentNode.textContent!.trim());
      }
      for (const name of ["aria-label", "title", "placeholder"]) {
        for (const element of document.body.querySelectorAll(`[${name}]:not([translate="no"])`)) texts.push(element.getAttribute(name)!);
      }
      return { texts, tooWide: document.documentElement.scrollWidth - innerWidth };
    });
    expect(tooWide, `${path} in ${locale} is wider than a phone`).toBeLessThanOrEqual(0);
    found.set(path, texts);
  }
  await context.close();
  return found;
}

for (let group = 0; group < GROUPS; group++) {
  // If this fails after you added a text, add it to every file in lib/i18n/languages/.
  test(`no text is left in English, part ${group + 1}`, async ({ browser, baseURL }) => {
    const pages = PAGES.filter((_, i) => i % GROUPS === group);
    const english = await textsOn(browser, "en", baseURL!, pages);
    const malay = await textsOn(browser, "ms", baseURL!, pages);
    for (const path of pages) {
      const same = malay.get(path)!.filter((text) => /[a-z]{3}/i.test(text) && text !== "RiqoPDF" && TEXTS[text] !== text && english.get(path)!.includes(text));
      expect(same, path).toEqual([]);
      expect(malay.get(path), path).toContain(TEXTS["Source code (AGPL license)"]); // The license asks for it.
    }
  });
}
