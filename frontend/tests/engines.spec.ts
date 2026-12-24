import { expect, test } from "@playwright/test";
import { PDFDocument, PDFName } from "pdf-lib";
import { clientEngines } from "../lib/client-tools";
import { outputFilename } from "../lib/filenames";
import { inspectPdf } from "../lib/pdf-inspect";
import { fingerprint, receiptText } from "../lib/receipt";
import { toolWarnings } from "../lib/tool-warnings";
import { SECRET, allStreams, countPageObjects, drawn, formData, pageWidths, samplePdf, signedPdf, toFile } from "./helpers";

async function run(tool: string, fields: Parameters<typeof formData>[0]): Promise<ArrayBuffer> {
  const res = await clientEngines[tool](formData(fields));
  return res!.arrayBuffer();
}

test.describe("pages that are left out", () => {
  test("sample really contains the secret", async () => {
    expect(await allStreams(await samplePdf())).toContain(drawn(SECRET));
  });

  for (const [tool, options] of [
    ["organize-pdf", { delete_pages: "2" }],
    ["organize-pdf", { order: "3,1" }],
    ["split-pdf", { mode: "pages", pages: "1" }],
  ] as const) {
    test(`${tool} ${JSON.stringify(options)} leaves nothing of them in the file`, async () => {
      const out = await run(tool, { file: toFile(await samplePdf()), ...options });
      expect(await allStreams(out)).not.toContain(drawn(SECRET));
      expect(await countPageObjects(out)).toBe((await pageWidths(out)).length);
    });
  }
});

test("links between kept pages still work", async () => {
  const out = await PDFDocument.load(await run("organize-pdf", { file: toFile(await samplePdf()), order: "3,1" }));
  const [third, first] = out.getPages();
  const dests = first.node
    .Annots()!
    .asArray()
    .map((ref) => out.context.lookup(ref)?.toString() ?? "")
    .filter((annot) => annot.includes("/Dest"));
  expect(dests).toHaveLength(2);
  expect(dests[1]).toContain(`/Dest [ ${third.ref}`);
});

test("organize follows the order, repeats pages and turns them individually", async () => {
  const out = await PDFDocument.load(
    await run("organize-pdf", { file: toFile(await samplePdf()), order: "3,1,1", rotations: "0,90,270" }),
  );
  expect(out.getPages().map((p) => [p.getWidth(), p.getRotation().angle])).toEqual([[103, 0], [101, 90], [101, 270]]);
});

test("merge keeps every page once, in file order", async () => {
  const [a, b] = [toFile(await samplePdf(), "a.pdf"), toFile(await samplePdf(), "b.pdf")];
  const out = await run("merge-pdf", { files: [a, b] });
  expect(await pageWidths(out)).toEqual([101, 102, 103, 101, 102, 103]);
  expect(await countPageObjects(out)).toBe(6);
});

for (const pages of ["abc", "1-5-7", "0", "1-999999999999"]) {
  test(`page range "${pages}" is refused quickly`, async () => {
    await expect(run("rotate-pdf", { file: toFile(await samplePdf()), pages })).rejects.toThrow(/page/i);
  });
}

test("watermarks stay on the page at every position and rotation, however long", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 500]);
  const blank = toFile(await doc.save());
  for (const text of ["DRAFT", "DO NOT DISTRIBUTE OUTSIDE THE COMPANY ".repeat(3)]) {
    for (const rotation of [0, 90, 180, 270]) {
      for (const position of ["center", "top-left", "top-right", "bottom-left", "bottom-right"]) {
        const out = await run("watermark", {
          file: blank, watermark_type: "text", text, position, opacity: "1", rotation: String(rotation), tile: "false",
        });
        const [, cos, sin, x, y] = (await allStreams(out)).match(/(\S+) (\S+) \S+ \S+ (\S+) (\S+) Tm/)!.map(Number);
        const size = Number((await allStreams(out)).match(/(\S+) Tf/)![1]);
        const { StandardFonts } = await import("pdf-lib");
        const length = (await doc.embedFont(StandardFonts.Helvetica)).widthOfTextAtSize(text.trim(), size);
        for (const [px, py] of [[x, y], [x + cos * length, y + sin * length]]) {
          expect(px, `${position} ${rotation} x`).toBeGreaterThanOrEqual(0);
          expect(px, `${position} ${rotation} x`).toBeLessThanOrEqual(400);
          expect(py, `${position} ${rotation} y`).toBeGreaterThanOrEqual(0);
          expect(py, `${position} ${rotation} y`).toBeLessThanOrEqual(500);
        }
      }
    }
  }
});

test("a watermark the built-in font can't draw gets a clear message", async () => {
  await expect(
    run("watermark", { file: toFile(await samplePdf()), watermark_type: "text", text: "机密", opacity: "1" }),
  ).rejects.toThrow(/Latin letters/);
});

test("inspection finds forms, signatures and fonts that aren't embedded", async () => {
  expect(await inspectPdf(toFile(await samplePdf()))).toEqual({
    encrypted: false, signed: false, hasFormFields: true, missingFonts: [],
  });
  expect((await inspectPdf(toFile(await signedPdf())))!.signed).toBe(true);

  const doc = await PDFDocument.create();
  doc.addPage();
  doc.context.register(doc.context.obj({ Type: "Font", Subtype: "TrueType", BaseFont: "Garamond" }));
  expect((await inspectPdf(toFile(await doc.save())))!.missingFonts).toEqual(["Garamond"]);
  expect(await inspectPdf(toFile(new TextEncoder().encode("not a pdf")))).toBeNull();
});

test("warnings match what each tool changes", () => {
  const facts = { encrypted: false, signed: false, hasFormFields: true, missingFonts: ["Garamond"] };
  expect(toolWarnings("rotate-pdf", [facts])).toEqual([]);
  expect(toolWarnings("merge-pdf", [facts])).toHaveLength(1);
  expect(toolWarnings("compress-pdf", [facts])).toHaveLength(2);
  expect(toolWarnings("rotate-pdf", [{ ...facts, signed: true }])[0]).toContain("digitally signed");
  expect(toolWarnings("unlock-pdf", [{ ...facts, encrypted: true }])).toEqual([]);
});

test("results are named after the original, safely", () => {
  expect(outputFilename("contract.pdf", "rotated.pdf")).toBe("contract-rotated.pdf");
  expect(outputFilename("contract.pdf", "converted.docx")).toBe("contract.docx");
  expect(outputFilename("v1.2 final.pdf", "split_pages.zip")).toBe("v1.2 final-split-pages.zip");
  expect(outputFilename('../a:b"c\n.pdf', "signed.pdf")).toBe("_a_b_c_-signed.pdf");
  expect(outputFilename(undefined, "merged.pdf")).toBe("merged.pdf");
  expect(outputFilename("x".repeat(400) + ".pdf", "signed.pdf").length).toBeLessThan(140);
});

test("receipt lists the fingerprints of the originals and the result", async () => {
  const original = (await fingerprint("a.pdf", new Blob(["hello"])))!;
  // printf hello | sha256sum
  expect(original.sha256).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  const text = receiptText("rotate-pdf", new Date(0), [original], { ...original, name: "a-rotated.pdf" });
  expect(text).toContain("Tool: Rotate PDF");
  expect(text).toContain("Finished: 1970-01-01T00:00:00.000Z");
  expect(text).toContain("a-rotated.pdf (5 bytes)");
});

test("typed form text stays visible after pages are copied", async () => {
  const out = await PDFDocument.load(await run("organize-pdf", { file: toFile(await samplePdf()), order: "1" }));
  const widget = out.getPages()[0].node.Annots()!.asArray().map((ref) => out.context.lookup(ref)!.toString()).find((a) => a.includes("/Widget"));
  expect(widget).toContain("/AP");
  expect(out.catalog.has(PDFName.of("AcroForm"))).toBe(false);
});
