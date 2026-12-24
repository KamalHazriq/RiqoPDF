"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/api";
import { outputFilename } from "@/lib/filenames";
import { fingerprint, receiptText, type FileFingerprint } from "@/lib/receipt";

interface ResultReceiptProps {
  tool: string;
  originals: File[];
  result: { blob: Blob; filename: string; finishedAt: Date };
}

/** SHA-256 of the result, plus a downloadable record of what it was made from. */
export function ResultReceipt({ tool, originals, result }: ResultReceiptProps) {
  const [resultPrint, setResultPrint] = useState<FileFingerprint | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  // Hashing reads the whole file, so wait until someone asks for it.
  async function showFingerprint() {
    if (resultPrint) return;
    const print = await fingerprint(result.filename, result.blob);
    if (print) setResultPrint(print);
    else setUnavailable(true);
  }

  async function saveReceipt() {
    if (!resultPrint) return;
    const prints = await Promise.all(originals.map((file) => fingerprint(file.name, file)));
    const text = receiptText(tool, result.finishedAt, prints.filter((p) => p !== null), resultPrint);
    downloadBlob(new Blob([text], { type: "text/plain" }), outputFilename(result.filename, "receipt.txt"));
  }

  return (
    <details
      className="w-full text-sm text-neutral-500 dark:text-neutral-400"
      onToggle={(e) => e.currentTarget.open && showFingerprint()}
    >
      <summary className="mx-auto w-fit cursor-pointer rounded-md px-1 hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        File fingerprint
      </summary>
      <div className="mt-3 flex flex-col items-center gap-3 text-center">
        {unavailable && <p>Fingerprints need a secure (HTTPS) connection.</p>}
        {resultPrint && (
          <>
            <code className="w-full break-all rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
              {resultPrint.sha256}
            </code>
            <p className="max-w-prose text-xs">
              This SHA-256 code changes if even one byte of the file does. The receipt lists it with your
              originals&apos; codes, so you can check later which file came from which.
            </p>
            <Button variant="outline" size="sm" onClick={saveReceipt}>
              Save receipt
            </Button>
          </>
        )}
      </div>
    </details>
  );
}
