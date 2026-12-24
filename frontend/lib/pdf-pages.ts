import { PDFDict, PDFDocument, PDFName, PDFNull, PDFObject, PDFObjectCopier, PDFPage, PDFRef } from "pdf-lib";

/**
 * Append the given pages of `src` to `out`, in the given order.
 *
 * Use this instead of pdf-lib's own copyPages. That one follows every
 * reference it meets, so a link on a kept page (any table of contents) pulls
 * the page it points at into the file: a "deleted" page stays in the output,
 * invisible but recoverable. Here the copier is told up front where each
 * source page ends up. Links between kept pages keep working, and references
 * to left-out pages become null.
 */
export async function appendPages(out: PDFDocument, src: PDFDocument, indices: number[]): Promise<PDFPage[]> {
  await src.flush();
  const srcPages = src.getPages();
  const copier = PDFObjectCopier.for(src.context, out.context);
  // The copier's own source -> copy lookup. Not in pdf-lib's public types.
  const copies = (copier as unknown as { traversedObjects: Map<PDFObject, PDFObject> }).traversedObjects;

  const newRefs = indices.map(() => out.context.nextRef());
  for (const page of srcPages) copies.set(page.ref, PDFNull);
  indices.forEach((srcIndex, i) => {
    const { ref } = srcPages[srcIndex];
    if (copies.get(ref) === PDFNull) copies.set(ref, newRefs[i]);
  });

  // A form field's parent lists its widgets on every page, left-out ones
  // included. The new file has no form dictionary, so nothing needs the parent.
  for (const srcIndex of new Set(indices)) {
    for (const entry of srcPages[srcIndex].node.Annots()?.asArray() ?? []) {
      const annot = src.context.lookup(entry);
      if (!(annot instanceof PDFDict) || annot.get(PDFName.of("Subtype")) !== PDFName.of("Widget")) continue;
      const parent = annot.get(PDFName.of("Parent"));
      if (parent instanceof PDFRef) copies.set(parent, PDFNull);
    }
  }

  return indices.map((srcIndex, i) => {
    const node = copier.copy(srcPages[srcIndex].node);
    out.context.assign(newRefs[i], node);
    return out.addPage(PDFPage.of(node, newRefs[i], out));
  });
}
