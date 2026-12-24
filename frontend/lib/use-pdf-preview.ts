"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPdfForPreview } from "./pdf-thumbnail";

type Opened = { file: File; doc: PDFDocumentProxy } | { file: File; error: string };

/** Opens a PDF for previews, and closes it when the file changes. */
export function usePdfPreview(file: File | undefined) {
  const [opened, setOpened] = useState<Opened | null>(null);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let openedDoc: PDFDocumentProxy | null = null;
    openPdfForPreview(file).then(
      (doc) => {
        openedDoc = doc;
        if (cancelled) doc.destroy();
        else setOpened({ file, doc });
      },
      (err) => {
        if (cancelled) return;
        const locked = err instanceof Error && err.name === "PasswordException";
        setOpened({
          file,
          error: locked
            ? "This PDF is password-protected. Use Unlock PDF first, then come back."
            : "Couldn't open this PDF. If it's damaged, try Repair PDF first.",
        });
      },
    );
    return () => {
      cancelled = true;
      openedDoc?.destroy();
    };
  }, [file]);

  const current = file && opened?.file === file ? opened : null;
  return {
    doc: current && "doc" in current ? current.doc : null,
    error: current && "error" in current ? current.error : null,
    opening: Boolean(file) && !current,
  };
}
