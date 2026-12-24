import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { ApiError } from "./api";
import { boxOnPage, type ViewBox } from "./page-geometry";

export type FormFieldType = "text" | "multiline" | "checkbox" | "radio" | "dropdown";

/** A field to add. Radio buttons with the same name form one group. */
export interface NewField extends ViewBox {
  id: string;
  page: number; // 0-based
  type: FormFieldType;
  name: string;
  /** Dropdown choices, or this radio button's value. */
  options: string[];
  required: boolean;
}

export async function addFormFields(doc: PDFDocument, fields: NewField[]): Promise<void> {
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const taken = new Set(form.getFields().map((field) => field.getName()));
  const radios = new Map<string, ReturnType<typeof form.createRadioGroup>>();
  const pages = doc.getPages();

  for (const spec of fields) {
    const page = pages[spec.page];
    const name = spec.name.trim();
    if (!page) continue;
    if (!name) throw new ApiError("Give every field a name.");
    if (taken.has(name) && !(spec.type === "radio" && radios.has(name))) {
      throw new ApiError(`Two fields are called "${name}". Give each one its own name.`);
    }
    // A dot would split the name into a parent and child field.
    if (name.includes(".")) throw new ApiError(`Field names can't contain dots: "${name}".`);
    taken.add(name);

    const turn = page.getRotation().angle;
    const box = boxOnPage(page, spec);
    // pdf-lib turns the widget around its corner, so hand it the size as seen.
    const [width, height] = turn % 180 ? [box.height, box.width] : [box.width, box.height];
    const options = {
      x: box.x,
      y: box.y,
      width,
      height,
      borderWidth: 1,
      borderColor: rgb(0.45, 0.45, 0.45),
      backgroundColor: rgb(1, 1, 1),
      textColor: rgb(0.07, 0.09, 0.15),
      font,
    };

    let field;
    if (spec.type === "checkbox") {
      field = form.createCheckBox(name);
      field.addToPage(page, options);
    } else if (spec.type === "radio") {
      const value = spec.options[0]?.trim();
      if (!value) throw new ApiError(`Give every "${name}" button its own value.`);
      field = radios.get(name) ?? form.createRadioGroup(name);
      if (field.getOptions().includes(value)) throw new ApiError(`Two "${name}" buttons have the value "${value}".`);
      radios.set(name, field);
      field.addOptionToPage(value, page, options);
    } else if (spec.type === "dropdown") {
      const choices = spec.options.map((option) => option.trim()).filter(Boolean);
      if (!choices.length) throw new ApiError(`Add at least one choice to "${name}".`);
      field = form.createDropdown(name);
      field.addOptions(choices);
      field.addToPage(page, options);
      field.setFontSize(11);
    } else {
      field = form.createTextField(name);
      if (spec.type === "multiline") field.enableMultiline();
      field.addToPage(page, options);
      field.setFontSize(11);
    }
    if (spec.required) field.enableRequired();
    if (turn) {
      for (const widget of field.acroField.getWidgets()) {
        widget.setRectangle(box);
        widget.getOrCreateAppearanceCharacteristics().setRotation(turn);
      }
    }
  }
  form.acroForm.dict.set(PDFName.of("NeedAppearances"), doc.context.obj(false));
}
