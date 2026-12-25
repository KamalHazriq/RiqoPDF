"use client";

import { useState, type ReactNode } from "react";
import { SelectField } from "@/components/fields";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { callTool } from "@/lib/api";
import { LANGUAGES, type Language } from "@/lib/languages";

interface ConvertToolProps {
  tool: string;
  title: string;
  description: string;
  accept?: string;
  uploadLabel?: string;
  runLabel: string;
  fallbackFilename: string;
  /** Ask which language to read scanned pages in. */
  readsScans?: boolean;
  /** Extra form fields to send, and the controls for them. */
  fields?: Record<string, string>;
  children?: ReactNode;
  ready?: boolean;
  renderResultInfo?: (res: Response) => ReactNode;
}

/** Most devices read a scan much faster than the small free server, which still does it if this fails. */
async function readScans(file: File, language: Language): Promise<File> {
  try {
    const { addTextLayer } = await import("@/lib/ocr");
    const read = await addTextLayer(file, [language], false);
    return read ? new File([read.bytes as BlobPart], file.name, { type: file.type }) : file;
  } catch {
    return file;
  }
}

/** A page for tools that turn each file into another one, any number at a time. */
export function ConvertTool({
  tool,
  title,
  description,
  accept = "application/pdf",
  uploadLabel = "Drag & drop PDFs, or click to upload",
  runLabel,
  fallbackFilename,
  readsScans = false,
  fields = {},
  children,
  ready = true,
  renderResultInfo,
}: ConvertToolProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [language, setLanguage] = useState<Language>("eng");
  const sent = readsScans ? { ...fields, language } : fields;

  return (
    <ToolPageShell title={title} description={description}>
      <Uploader accept={accept} multiple files={files} onFilesChange={setFiles} label={uploadLabel} />

      {(children || readsScans) && (
        <div className="mt-6 flex flex-col gap-5">
          {children}
          {readsScans && (
            <SelectField
              label="Language, for scanned pages"
              hint="Scans and photos of paper are read automatically. Other PDFs don't use this."
              value={language}
              options={LANGUAGES}
              onChange={setLanguage}
            />
          )}
        </div>
      )}

      <div className="mt-6">
        <ProcessFlow
          inputs={JSON.stringify(sent)}
          tool={tool}
          files={files}
          batch
          canRun={files.length > 0 && ready}
          fallbackFilename={fallbackFilename}
          runLabel={runLabel}
          renderResultInfo={(res) => {
            const scanned = Number(res.headers.get("x-scanned-pages"));
            return (
              <>
                {renderResultInfo?.(res)}
                {scanned > 0 && (
                  <p className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                    Read {scanned} scanned {scanned === 1 ? "page" : "pages"}. Check names and numbers: reading a scan is never perfect.
                  </p>
                )}
              </>
            );
          }}
          run={async (file) => {
            const formData = new FormData();
            formData.append("file", readsScans ? await readScans(file, language) : file);
            for (const [name, value] of Object.entries(sent)) formData.append(name, value);
            return callTool(tool, formData);
          }}
        />
      </div>
    </ToolPageShell>
  );
}
