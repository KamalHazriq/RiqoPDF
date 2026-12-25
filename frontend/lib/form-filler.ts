import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  type PDFField,
  type PDFPage,
} from "pdf-lib";
import { boxAsSeen, boxInPoints, type ViewBox } from "./page-geometry";
import { textStamp } from "./stamps";

export type FieldValue = string | boolean;

/** One spot on a page where a field is filled in. */
export interface FillSpot extends ViewBox {
  key: string;
  page: number;
  name: string;
  kind: "text" | "multiline" | "checkbox" | "radio" | "choice";
  /** Choices for a dropdown, or this radio button's own value. */
  options: string[];
  required: boolean;
  readOnly: boolean;
  maxLength?: number;
}

function kindOf(field: PDFField): FillSpot["kind"] | null {
  if (field instanceof PDFTextField) return field.isMultiline() ? "multiline" : "text";
  if (field instanceof PDFCheckBox) return "checkbox";
  if (field instanceof PDFRadioGroup) return "radio";
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return "choice";
  return null;
}

function currentValue(field: PDFField): FieldValue {
  if (field instanceof PDFTextField) return field.getText() ?? "";
  if (field instanceof PDFCheckBox) return field.isChecked();
  if (field instanceof PDFRadioGroup) return field.getSelected() ?? "";
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return field.getSelected()[0] ?? "";
  return "";
}

function widgetPages(doc: PDFDocument): Map<unknown, { page: PDFPage; index: number }> {
  const pages = new Map<unknown, { page: PDFPage; index: number }>();
  doc.getPages().forEach((page, index) => {
    for (const entry of page.node.Annots()?.asArray() ?? []) pages.set(doc.context.lookup(entry), { page, index });
  });
  return pages;
}

/** The fields someone can fill in, where they are, and what's in them now. */
export function readForm(doc: PDFDocument): { spots: FillSpot[]; values: Record<string, FieldValue> } {
  const spots: FillSpot[] = [];
  const values: Record<string, FieldValue> = {};
  const pages = widgetPages(doc);
  for (const field of doc.getForm().getFields()) {
    const kind = kindOf(field);
    if (!kind) continue;
    const name = field.getName();
    values[name] = currentValue(field);
    const options = field instanceof PDFRadioGroup || field instanceof PDFDropdown || field instanceof PDFOptionList ? field.getOptions() : [];
    field.acroField.getWidgets().forEach((widget, i) => {
      const place = pages.get(widget.dict);
      if (!place) return;
      spots.push({
        key: `${name}/${i}`,
        page: place.index,
        name,
        kind,
        options: kind === "radio" ? [options[i] ?? options[0]] : options,
        required: field.isRequired(),
        readOnly: field.isReadOnly(),
        maxLength: field instanceof PDFTextField ? field.getMaxLength() : undefined,
        ...boxAsSeen(place.page, widget.getRectangle()),
      });
    });
  }
  return { spots, values };
}

/** Type the values in. With `finalize`, they become part of the page and can't be edited. */
export async function fillForm(doc: PDFDocument, values: Record<string, FieldValue>, finalize: boolean): Promise<void> {
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = widgetPages(doc);
  let needsViewerFonts = false;

  for (const field of form.getFields()) {
    const value = values[field.getName()];
    if (value === undefined || value === currentValue(field)) continue;
    if (field instanceof PDFCheckBox) {
      if (value) field.check();
      else field.uncheck();
    } else if (field instanceof PDFRadioGroup) {
      if (value) field.select(value as string);
      else field.clear();
    } else if (field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList) {
      if (field instanceof PDFTextField) field.setText((value as string) || undefined);
      else if (value) field.select(value as string);
      else field.clear();
      try {
        font.encodeText((value as string).replaceAll("\n", " "));
        field.updateAppearances(font);
      } catch {
        // The PDF's built-in font can't draw this language.
        if (finalize) await stampOver(doc, field, value as string, pages);
        else needsViewerFonts = true;
      }
    }
  }

  if (finalize) {
    form.flatten({ updateFieldAppearances: false });
    dropDeletedAnnotations(doc);
  }
  // Asks the reader's app to draw the text with its own fonts.
  else if (needsViewerFonts) form.acroForm.dict.set(PDFName.of("NeedAppearances"), doc.context.obj(true));
}

/** Flattening deletes the fields but leaves the pages pointing at them, which some viewers complain about. */
function dropDeletedAnnotations(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) if (!annots.lookup(i)) annots.remove(i);
  }
}

/** Draw the text on the page itself, and empty the field so nothing covers it. */
async function stampOver(doc: PDFDocument, field: PDFTextField | PDFDropdown | PDFOptionList, text: string, pages: ReturnType<typeof widgetPages>) {
  const multiline = field instanceof PDFTextField && field.isMultiline();
  for (const widget of field.acroField.getWidgets()) {
    const place = pages.get(widget.dict);
    if (!place) continue;
    const { right, up, width, height } = boxInPoints(place.page, boxAsSeen(place.page, widget.getRectangle()));
    const size = multiline ? 11 : Math.min(12, height * 0.7);
    const stamp = await textStamp(doc, text, { size, color: "#111827" }, width - 4);
    const scale = Math.min(1, (height - 2) / stamp.height);
    const room = height - stamp.height * scale;
    stamp.draw(place.page, right + 2, up + (multiline ? room - 2 : room / 2), { scale });
  }
  if (field instanceof PDFTextField) field.setText(undefined);
  else field.clear();
  field.updateAppearances(await doc.embedFont(StandardFonts.Helvetica));
}
