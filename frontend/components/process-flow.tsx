"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import { FileChecks } from "@/components/file-checks";
import { ResultReceipt } from "@/components/result-receipt";
import { Button } from "@/components/ui/button";
import { ApiError, downloadBlob, filenameFromDisposition } from "@/lib/api";
import { outputFilename } from "@/lib/filenames";

type Stage = "idle" | "processing" | "done" | "error";

interface Result {
  blob: Blob;
  filename: string;
  response: Response;
  finishedAt: Date;
}

interface ProcessFlowProps {
  /** Tool slug, as in tools-catalog. */
  tool: string;
  /** The files being processed: checked before the run, and used to name the result. */
  files: File[];
  canRun: boolean;
  run: () => Promise<Response>;
  fallbackFilename: string;
  runLabel?: string;
  /** Extra info to render once the result is ready, e.g. compression stats. */
  renderResultInfo?: (res: Response) => React.ReactNode;
}

export function ProcessFlow({
  tool,
  files,
  canRun,
  run,
  fallbackFilename,
  runLabel = "Process",
  renderResultInfo,
}: ProcessFlowProps) {
  const [lastRun, setLastRun] = useState<{ stage: Stage; files: File[] }>({ stage: "idle", files });
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  // A finished or failed run belongs to the files it ran on. Once those
  // change, go back to the start instead of offering the old download.
  const stage = lastRun.files === files ? lastRun.stage : "idle";
  const setStage = (next: Stage) => setLastRun({ stage: next, files });

  async function handleRun() {
    setStage("processing");
    setError(null);
    try {
      const res = await run();
      const blob = await res.blob();
      setResult({
        blob,
        filename: outputFilename(files[0]?.name, filenameFromDisposition(res, fallbackFilename)),
        response: res,
        finishedAt: new Date(),
      });
      setStage("done");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setStage("error");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FileChecks tool={tool} files={files} />
      <AnimatePresence mode="wait">
        {stage === "idle" && (
          <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Button size="lg" disabled={!canRun} onClick={handleRun} className="w-full">
              {runLabel}
            </Button>
          </motion.div>
        )}

        {stage === "processing" && (
          <motion.div
            key="processing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-3 rounded-2xl border border-neutral-200 bg-surface p-8 shadow-[var(--shadow-resting)] dark:border-neutral-800"
          >
            <Loader2 className="animate-spin text-primary-text" size={28} />
            <p className="text-sm text-neutral-500">Processing your file…</p>
            <div className="relative h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
              <motion.div
                className="absolute inset-y-0 w-1/3 rounded-full bg-primary"
                initial={{ left: "-33%" }}
                animate={{ left: "100%" }}
                transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
              />
            </div>
          </motion.div>
        )}

        {stage === "done" && result && (
          <motion.div
            key="done"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center gap-4 rounded-2xl border border-neutral-200 bg-surface p-8 shadow-[var(--shadow-resting)] dark:border-neutral-800"
          >
            <CheckCircle2 className="text-green-600" size={32} />
            <p className="text-sm font-medium">Your file is ready</p>
            {renderResultInfo?.(result.response)}
            <Button className="max-w-full" onClick={() => downloadBlob(result.blob, result.filename)}>
              <Download size={16} className="shrink-0" />
              <span className="truncate">Download {result.filename}</span>
            </Button>
            <ResultReceipt tool={tool} originals={files} result={result} />
            <button
              type="button"
              onClick={() => setStage("idle")}
              className="rounded-md text-xs text-neutral-400 transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-950"
            >
              Run again
            </button>
          </motion.div>
        )}

        {stage === "error" && (
          <motion.div
            key="error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-8 shadow-[var(--shadow-resting)] dark:border-red-900 dark:bg-red-950"
          >
            <XCircle className="text-red-600" size={28} />
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
            <Button variant="outline" onClick={() => setStage("idle")}>
              Try again
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
