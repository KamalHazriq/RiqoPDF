import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";
import { readForm } from "../lib/form-filler";
import { allStreams, blankPage, drawn, pageWidths, run, samplePdf, seenText, toFile } from "./helpers";

/** Every way a page can be stored: turned, cropped, or both. */
const PAGES = [0, 90, 180, 270].flatMap((turn) => [false, true].map((cropped) => [turn, cropped] as const));

test.describe("things land where the reader sees them", () => {
  for (const [turn, cropped] of PAGES) {
    const name = `page turned ${turn}${cropped ? " and cropped" : ""}`;

    test(`page numbers, ${name}`, async () => {
      const file = await blankPage(turn, cropped);
      const [right] = await seenText(await run("page-numbers", { file, position: "bottom-right", margin: "20", font_size: "10" }));
      expect(right).toMatchObject({ text: "1", angle: 0 });
      expect(right.x).toBeCloseTo(300 - 20 - 5.56, 1);
      expect(right.y).toBeGreaterThan(370);
      expect(right.y).toBeLessThan(380);
      const [left] = await seenText(await run("page-numbers", { file, position: "top-left", margin: "20", font_size: "10" }));
      expect(left.x).toBeCloseTo(20, 1);
      expect(left.y).toBeCloseTo(20 + 9.3, 1);
    });

    test(`text and signatures, ${name}`, async () => {
      const item = { id: "a", type: "text", page: 0, xPct: 25, yPct: 50, wPct: 50, hPct: 5, text: "Hello", fontSize: 12, color: "#000000" };
      const [text] = await seenText(await run("edit-pdf", { file: await blankPage(turn, cropped), items: JSON.stringify([item]) }));
      expect(text).toMatchObject({ text: "Hello", angle: 0 });
      expect([text.x, text.size]).toEqual([expect.closeTo(75, 1), expect.closeTo(12, 1)]);
      expect(text.y).toBeCloseTo(200 + 12 * 0.93, 1);
    });

    test(`crop, ${name}`, async () => {
      const marked = await run("page-numbers", { file: await blankPage(turn, cropped), position: "top-left", margin: "50", font_size: "10" });
      const out = await run("crop-pdf", { file: toFile(new Uint8Array(marked)), top_percent: "10", left_percent: "10", right_percent: "30", bottom_percent: "0" });
      const [text] = await seenText(out);
      expect(text.x).toBeCloseTo(50 - 30, 1);
      expect(text.y).toBeCloseTo(50 + 9.3 - 40, 1);
      const page = (await PDFDocument.load(out)).getPage(0).getCropBox();
      expect([page.width, page.height].sort((a, b) => a - b)).toEqual([expect.closeTo(180, 1), expect.closeTo(360, 1)]);
    });

    test(`form fields, ${name}`, async () => {
      const field = { id: "a", page: 0, type: "text", name: "Full name", options: [], required: true, xPct: 10, yPct: 20, wPct: 50, hPct: 6 };
      const form = await run("pdf-forms", { file: await blankPage(turn, cropped), fields: JSON.stringify([field]) });
      const [spot] = readForm(await PDFDocument.load(form)).spots;
      expect(spot).toMatchObject({ name: "Full name", kind: "text", required: true });
      // Within half a percent: the field's border is drawn around the area.
      for (const side of ["xPct", "yPct", "wPct", "hPct"] as const) expect(spot[side]).toBeCloseTo(field[side], 0);
      const filled = await run("pdf-forms", { file: toFile(new Uint8Array(form)), values: JSON.stringify({ "Full name": "Ada" }), finalize: "true" });
      const [text] = await seenText(filled);
      expect(text).toMatchObject({ text: "Ada", angle: 0 });
      expect(text.x).toBeGreaterThan(30);
      expect(text.x).toBeLessThan(40);
      expect(text.y).toBeGreaterThan(80);
      expect(text.y).toBeLessThan(104);
    });
  }
});

test.describe("watermark", () => {
  const base = { watermark_type: "text", text: "DRAFT", opacity: "0.5" };

  test("turns by the angle asked for and goes behind the page's own content", async () => {
    const file = toFile(await samplePdf());
    const over = await seenText(await run("watermark", { file, ...base, rotation: "45" }));
    expect(over.filter((t) => t.text === "DRAFT").map((t) => t.angle)).toEqual([45, 45, 45]);
    expect(over.filter((t) => t.page === 1).at(-1)!.text).toBe("DRAFT");
    const under = await seenText(await run("watermark", { file, ...base, layer: "under" }));
    expect(under.filter((t) => t.page === 1)[0].text).toBe("DRAFT");
    expect(under.map((t) => t.text)).toContain("Page 1");
  });

  test("fills the page, and only the pages asked for", async () => {
    const out = await seenText(await run("watermark", { file: toFile(await samplePdf()), ...base, tile: "true", size_percent: "20", pages: "2-" }));
    const count = (page: number) => out.filter((t) => t.page === page && t.text === "DRAFT").length;
    expect(count(1)).toBe(0);
    expect(count(2)).toBeGreaterThan(6);
    expect(count(3)).toBeGreaterThan(6);
  });
});

test("page numbers skip a cover and swap sides on even pages", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i++) doc.addPage([300, 400]);
  const out = await seenText(
    await run("page-numbers", { file: toFile(await doc.save()), pages: "2-", template: "{n} of {total}", position: "bottom-right", facing: "true" }),
  );
  expect(out.map((t) => [t.page, t.text, t.x < 150 ? "left" : "right"])).toEqual([
    [2, "1 of 3", "left"],
    [3, "2 of 3", "right"],
    [4, "3 of 3", "left"],
  ]);
});

test.describe("split", () => {
  async function names(fields: Record<string, string>): Promise<Record<string, number[]>> {
    const zip = await JSZip.loadAsync(await run("split-pdf", { file: toFile(await samplePdf()), ...fields }));
    const entries = Object.values(zip.files).map(async (entry) => [entry.name, await pageWidths(await entry.async("uint8array"))]);
    return Object.fromEntries(await Promise.all(entries));
  }

  test("by ranges, including overlapping and open-ended ones", async () => {
    expect(await names({ mode: "ranges", pages: "1, 2-, 1" })).toEqual({ "page_1.pdf": [101], "pages_2-3.pdf": [102, 103], "page_1_3.pdf": [101] });
  });

  test("every few pages", async () => {
    expect(await names({ mode: "every-n", every: "2" })).toEqual({ "pages_1-2.pdf": [101, 102], "page_3.pdf": [103] });
  });

  test("by size, never over the limit", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let page = 0; page < 6; page++) {
      const sheet = doc.addPage([600, 800]);
      for (let i = 0; i < 400; i++) sheet.drawText(String(Math.random()), { x: (i % 8) * 70, y: 780 - Math.floor(i / 8) * 15, size: 8, font });
    }
    const file = toFile(await doc.save());
    const limit = 0.04;
    const zip = await JSZip.loadAsync(await run("split-pdf", { file, mode: "size", max_mb: String(limit) }));
    const parts = await Promise.all(Object.values(zip.files).map((entry) => entry.async("uint8array")));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.length).toBeLessThan(6);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(limit * 1024 * 1024);
    await expect(run("split-pdf", { file, mode: "size", max_mb: "0.0001" })).rejects.toThrow(/on its own/);
  });
});

test("reordering alone keeps fillable fields, and page settings kept on a parent", async () => {
  const src = await PDFDocument.load(await samplePdf());
  // Some PDFs store the rotation once, for a whole group of pages.
  src.catalog.Pages().set(PDFName.of("Rotate"), src.context.obj(90));
  const out = await PDFDocument.load(await run("organize-pdf", { file: toFile(await src.save()), order: "3,1,2", rotations: "0,90,0" }));
  expect(out.getPages().map((page) => [page.getWidth(), page.getRotation().angle])).toEqual([[103, 90], [101, 180], [102, 90]]);
  expect(out.getForm().getTextField("shared").getText()).toBe("typed");
});

test("a scanned-in page size: pictures fit inside their page and margin", async () => {
  // A 2x1 PNG.
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADklEQVR4nGNgAAMBAQAABgAByNzT9QAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const files = [new File([png], "a.png", { type: "image/png" }), new File([png], "b.png", { type: "image/png" })];
  const out = await PDFDocument.load(await run("jpg-to-pdf", { files, page_size: "a4", margin: "big" }));
  expect(out.getPages().map((page) => page.getSize())).toEqual(Array(2).fill({ width: 841.89, height: 595.28 }));
  const streams = await allStreams(await out.save().then((bytes) => bytes.slice().buffer));
  expect(streams).toContain("761.89 0 0 380.945 0 0 cm");
  const zip = await JSZip.loadAsync(await run("jpg-to-pdf", { files, separate: "true" }));
  expect(Object.keys(zip.files)).toEqual(["image_1.pdf", "image_2.pdf"]);
});

test.describe("forms", () => {
  test("every kind of field can be added, then filled in", async () => {
    const at = (yPct: number) => ({ page: 0, xPct: 10, yPct, wPct: 40, hPct: 5, required: false });
    const fields = [
      { id: "1", type: "text", name: "Name", options: [], ...at(5) },
      { id: "2", type: "multiline", name: "Notes", options: [], ...at(15) },
      { id: "3", type: "checkbox", name: "Agree", options: [], ...at(30) },
      { id: "4", type: "radio", name: "Size", options: ["Small"], ...at(40) },
      { id: "5", type: "radio", name: "Size", options: ["Large"], ...at(50) },
      { id: "6", type: "dropdown", name: "Country", options: ["Malaysia", "Japan", ""], ...at(60) },
    ];
    const form = new Uint8Array(await run("pdf-forms", { file: await blankPage(), fields: JSON.stringify(fields) }));
    const { spots, values } = readForm(await PDFDocument.load(form));
    expect(spots.map((spot) => [spot.name, spot.kind, spot.options.join("/")])).toEqual([
      ["Name", "text", ""],
      ["Notes", "multiline", ""],
      ["Agree", "checkbox", ""],
      ["Size", "radio", "Small"],
      ["Size", "radio", "Large"],
      ["Country", "choice", "Malaysia/Japan"],
    ]);
    const answers = { ...values, Name: "Ada", Notes: "Line one\nLine two", Agree: true, Size: "Large", Country: "Japan" };
    const filled = await run("pdf-forms", { file: toFile(form), values: JSON.stringify(answers), finalize: "false" });
    expect(readForm(await PDFDocument.load(filled)).values).toEqual(answers);
    const locked = await run("pdf-forms", { file: toFile(form), values: JSON.stringify(answers), finalize: "true" });
    const finished = await PDFDocument.load(locked);
    expect(finished.getForm().getFields()).toEqual([]);
    expect(finished.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    expect((await seenText(locked)).map((t) => t.text)).toEqual(expect.arrayContaining(["Ada", "Line one", "Line two", "Japan"]));
  });

  test("duplicate names are refused", async () => {
    const field = { id: "1", type: "text", name: "Name", options: [], page: 0, xPct: 1, yPct: 1, wPct: 9, hPct: 9, required: false };
    await expect(run("pdf-forms", { file: await blankPage(), fields: JSON.stringify([field, field]) })).rejects.toThrow(/own name/);
  });
});

test("edits keep the page's own text and draw every kind of shape", async () => {
  const box = { page: 0, xPct: 10, yPct: 10, wPct: 30, hPct: 10, color: "#ff0000", thickness: 2 };
  const items = [
    ...["rectangle", "ellipse", "highlight", "cover", "line", "arrow"].map((type) => ({ id: type, type, ...box })),
    { id: "draw", type: "draw", ...box, points: [[0, 0], [0.5, 1], [1, 0]] },
  ];
  const out = await run("edit-pdf", { file: toFile(await samplePdf()), items: JSON.stringify(items) });
  const streams = await allStreams(out);
  expect(streams).toContain(drawn("Page 1"));
  expect(streams.match(/1 0 0 (RG|rg)/g)!.length).toBeGreaterThanOrEqual(8);
  expect((await PDFDocument.load(out)).getForm().getTextField("shared").getText()).toBe("typed");
});

test("rotating turns from where the page already is", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([100, 200]).setRotation(degrees(270));
  const file = toFile(await doc.save());
  const angle = async (fields: Record<string, string>) => (await PDFDocument.load(await run("rotate-pdf", { file, ...fields }))).getPage(0).getRotation().angle;
  expect(await angle({ degrees: "90" })).toBe(0);
  expect(await angle({ rotations: "-90" })).toBe(180);
});
