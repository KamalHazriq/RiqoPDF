"use client";

import { useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { CheckSquare, ChevronDownSquare, CircleDot, CopyPlus, Redo2, TextCursorInput, Trash2, Undo2, WrapText } from "lucide-react";
import { Checkbox, Choices, Field, TextField, inputClass } from "@/components/fields";
import { PageStage, PreviewStatus, type StageInfo } from "@/components/page-stage";
import { PlacedBox } from "@/components/placed-box";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import type { FormFieldType, NewField } from "@/lib/form-builder";
import { toFormData } from "@/lib/form-data";
import { readForm, type FieldValue, type FillSpot } from "@/lib/form-filler";
import { newAnnotationId } from "@/lib/pdf-editor-types";
import { useHistory } from "@/lib/use-history";
import { usePdfPreview } from "@/lib/use-pdf-preview";

const FIELD_TYPES: { type: FormFieldType; label: string; icon: typeof CheckSquare; size: [width: number, height: number] }[] = [
  { type: "text", label: "Text box", icon: TextCursorInput, size: [180, 22] },
  { type: "multiline", label: "Paragraph", icon: WrapText, size: [260, 80] },
  { type: "checkbox", label: "Checkbox", icon: CheckSquare, size: [16, 16] },
  { type: "radio", label: "One of several", icon: CircleDot, size: [16, 16] },
  { type: "dropdown", label: "Dropdown", icon: ChevronDownSquare, size: [160, 22] },
];

type ExistingForm = { file: File; spots: FillSpot[]; values: Record<string, FieldValue> };

export default function PdfFormsPage() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const { doc, error, opening } = usePdfPreview(file);
  const [form, setForm] = useState<ExistingForm | null>(null);
  const [mode, setMode] = useState<"fill" | "add">("add");
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [finalize, setFinalize] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const added = useHistory<NewField[]>([]);
  const fields = added.value;
  const selected = fields.find((field) => field.id === selectedId) ?? null;

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      const read = readForm(await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }));
      if (cancelled) return;
      setForm({ file, ...read });
      setValues(read.values);
      setMode(read.spots.length ? "fill" : "add");
    })().catch(() => {}); // Locked or damaged: the preview says so.
    return () => {
      cancelled = true;
    };
  }, [file]);

  const current = file && form?.file === file ? form : null;
  const spots = current?.spots ?? [];
  const changed = current !== null && Object.keys(values).some((name) => values[name] !== current.values[name]);

  function changeFiles(next: File[]) {
    setFiles(next);
    setPage(0);
    setSelectedId(null);
    added.reset([]);
  }

  async function addField(type: FormFieldType, from?: NewField) {
    const { size } = FIELD_TYPES.find((option) => option.type === type)!;
    const { width, height } = (await doc!.getPage(page + 1)).getViewport({ scale: 1 });
    const [wPct, hPct] = from ? [from.wPct, from.hPct] : [(size[0] / width) * 100, (size[1] / height) * 100];
    const last = from ?? fields.findLast((field) => field.page === page);
    const id = newAnnotationId();
    const taken = new Set([...fields.map((field) => field.name), ...Object.keys(form?.values ?? {})]);
    let number = 1;
    const base = { text: "Text", multiline: "Paragraph", checkbox: "Checkbox", radio: "Choice", dropdown: "Dropdown" }[type];
    while (taken.has(`${base} ${number}`)) number++;
    const group = from?.type === "radio" ? from : null;
    added.set((current) => [
      ...current,
      {
        id,
        page,
        type,
        // Another button for the same question shares its name.
        name: group ? group.name : `${base} ${number}`,
        options: type === "dropdown" ? (from?.options ?? ["Option 1", "Option 2"]) : type === "radio" ? [`Answer ${fields.filter((field) => field.name === group?.name).length + 1}`] : [],
        required: from?.required ?? false,
        // Below the last one, where the next question usually is.
        xPct: Math.min(last?.xPct ?? 15, 100 - wPct),
        yPct: Math.min(last ? last.yPct + last.hPct + 1.5 : 15, 100 - hPct),
        wPct,
        hPct,
      },
    ]);
    setSelectedId(id);
  }

  const change = (id: string, patch: Partial<NewField>, key?: string) =>
    added.set((current) => current.map((field) => (field.id === id ? { ...field, ...patch } : field)), key);
  const remove = (id: string) => added.set((current) => current.filter((field) => field.id !== id));

  const sent: Record<string, string> =
    mode === "fill" ? { values: JSON.stringify(values), finalize: String(finalize) } : { fields: JSON.stringify(fields) };

  return (
    <ToolPageShell wide title="PDF Forms" description="Fill in a form on your screen, or turn any PDF into a form others can fill in.">
      <Uploader accept="application/pdf" files={files} onFilesChange={changeFiles} label="Drag & drop a PDF, or click to upload" />
      <PreviewStatus opening={opening} error={error} />

      {doc && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col gap-5 lg:order-2">
            <Choices
              label="What to do"
              value={mode}
              onChange={setMode}
              options={[
                ["fill", "Fill in"],
                ["add", "Add fields"],
              ]}
            />
            {mode === "fill" ? (
              spots.length ? (
                <>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">Click the blue boxes on the page and type.</p>
                  <Checkbox checked={finalize} onChange={setFinalize} hint="Your answers become part of the page and can't be edited in a PDF reader.">
                    Lock in my answers
                  </Checkbox>
                </>
              ) : (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  This PDF has no fillable fields. To type on it anyway, use Edit PDF. To make it fillable, choose Add fields.
                </p>
              )
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {FIELD_TYPES.map(({ type, label, icon: Icon }) => (
                    <Button key={type} variant="outline" size="sm" onClick={() => addField(type)} className="justify-start">
                      <Icon size={14} />
                      {label}
                    </Button>
                  ))}
                </div>
                {selected ? (
                  <NewFieldOptions
                    key={selected.id}
                    field={selected}
                    onChange={(patch, key) => change(selected.id, patch, `${key} ${selected.id}`)}
                    onAnother={() => addField(selected.type, selected)}
                    onRemove={() => remove(selected.id)}
                  />
                ) : (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">
                    {fields.length ? "Select a field on the page to change it." : "Choose a field to put it on the page, then drag it into place."}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="min-w-0">
            {mode === "add" && (
              <div className="mb-3 flex justify-end">
                <Button variant="ghost" size="sm" aria-label="Undo" disabled={!added.canUndo} onClick={added.undo}>
                  <Undo2 size={16} />
                </Button>
                <Button variant="ghost" size="sm" aria-label="Redo" disabled={!added.canRedo} onClick={added.redo}>
                  <Redo2 size={16} />
                </Button>
              </div>
            )}
            <PageStage doc={doc} page={page} onPageChange={setPage} label={file.name} onBackgroundClick={() => setSelectedId(null)}>
              {(info) =>
                mode === "fill"
                  ? spots
                      .filter((spot) => spot.page === page)
                      .map((spot) => (
                        <FillInput
                          key={spot.key}
                          spot={spot}
                          info={info}
                          value={values[spot.name]}
                          onChange={(value) => setValues((current) => ({ ...current, [spot.name]: value }))}
                        />
                      ))
                  : fields
                      .filter((field) => field.page === page)
                      .map((field) => (
                        <PlacedBox
                          key={field.id}
                          box={field}
                          label={`${FIELD_TYPES.find((option) => option.type === field.type)!.label}: ${field.name}`}
                          selected={field.id === selectedId}
                          onSelect={() => setSelectedId(field.id)}
                          onChange={({ xPct, yPct, wPct, hPct }) => change(field.id, { xPct, yPct, wPct, hPct })}
                          onDelete={() => remove(field.id)}
                          className={`border border-primary bg-primary/10 ${field.type === "radio" ? "rounded-full" : ""}`}
                        >
                          {field.type !== "checkbox" && field.type !== "radio" && (
                            <span translate="no" className="block truncate px-1 text-neutral-700" style={{ fontSize: Math.min(11 * info.scale, 12) }}>
                              {field.name}
                            </span>
                          )}
                        </PlacedBox>
                      ))
              }
            </PageStage>
          </div>
        </div>
      )}

      <div className="mx-auto mt-8 max-w-2xl">
        <ProcessFlow
          tool="pdf-forms"
          files={files}
          inputs={JSON.stringify(sent)}
          canRun={files.length === 1 && (mode === "fill" ? spots.length > 0 && (changed || finalize) : fields.length > 0)}
          fallbackFilename={mode === "fill" ? "filled.pdf" : "form.pdf"}
          runLabel={mode === "fill" ? "Save filled form" : "Create fillable PDF"}
          run={(source) => callTool("pdf-forms", toFormData({ file: source, ...sent }))}
        />
      </div>
    </ToolPageShell>
  );
}

function NewFieldOptions({ field, onChange, onAnother, onRemove }: {
  field: NewField;
  onChange: (patch: Partial<NewField>, key: string) => void;
  onAnother: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <TextField
        label={field.type === "radio" ? "Question" : "Name"}
        hint={field.type === "radio" ? "Buttons with the same question belong together: only one can be chosen." : "Not printed on the page. Screen readers say it."}
        value={field.name}
        onChange={(e) => onChange({ name: e.target.value }, "name")}
      />
      {field.type === "radio" && (
        <TextField label="This button's answer" value={field.options[0]} onChange={(e) => onChange({ options: [e.target.value] }, "answer")} />
      )}
      {field.type === "dropdown" && (
        <Field label="Choices, one per line">
          {(ids) => (
            <textarea {...ids} rows={4} value={field.options.join("\n")} onChange={(e) => onChange({ options: e.target.value.split("\n") }, "choices")} className={inputClass} />
          )}
        </Field>
      )}
      <Checkbox checked={field.required} onChange={(required) => onChange({ required }, "required")}>
        Must be filled in
      </Checkbox>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={onAnother}>
          <CopyPlus size={14} />
          {field.type === "radio" ? "Add another answer" : "Duplicate"}
        </Button>
        <Button variant="outline" size="sm" onClick={onRemove}>
          <Trash2 size={14} />
          Delete
        </Button>
      </div>
    </div>
  );
}

function FillInput({ spot, info, value, onChange }: { spot: FillSpot; info: StageInfo; value: FieldValue; onChange: (value: FieldValue) => void }) {
  const height = (spot.hPct / 100) * info.height * info.scale;
  const props = {
    translate: "no" as const, // The form's own texts.
    "aria-label": spot.kind === "radio" ? `${spot.name}: ${spot.options[0]}` : spot.name,
    disabled: spot.readOnly,
    required: spot.required,
    className:
      "absolute border border-primary/60 bg-primary-tint/90 px-1 text-neutral-900 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60 dark:bg-[#e8f0fd]",
    style: {
      left: `${spot.xPct}%`,
      top: `${spot.yPct}%`,
      width: `${spot.wPct}%`,
      height: `${spot.hPct}%`,
      fontSize: spot.kind === "multiline" ? 11 * info.scale : Math.min(12 * info.scale, height * 0.7),
    },
  };
  if (spot.kind === "checkbox") {
    return <input type="checkbox" {...props} className={`${props.className} accent-primary`} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  }
  if (spot.kind === "radio") {
    return <input type="radio" name={spot.name} {...props} className={`${props.className} accent-primary`} checked={value === spot.options[0]} onChange={() => onChange(spot.options[0])} />;
  }
  if (spot.kind === "choice") {
    return (
      <select {...props} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {spot.options.map((option) => (
          <option key={option} translate="no">
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (spot.kind === "multiline") {
    return <textarea {...props} style={{ ...props.style, resize: "none" }} maxLength={spot.maxLength} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
  }
  return <input type="text" {...props} maxLength={spot.maxLength} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
}
