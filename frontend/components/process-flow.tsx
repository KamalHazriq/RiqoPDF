"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import { ContinueWith } from "@/components/continue-with";
import { FileChecks } from "@/components/file-checks";
import { ResultReceipt } from "@/components/result-receipt";
import { Button } from "@/components/ui/button";
import { downloadBlob, wakeServer } from "@/lib/api";
import { runEach, zipResults, type Failure, type Result } from "@/lib/batch";
import { reportProgress, useProgress } from "@/lib/progress";
import { getTool } from "@/lib/tools-catalog";

type Stage = "idle" | "processing" | "done" | "error";

/** A free server sleeps when nobody uses it, and takes a while to wake. */
const SLOW_START_MS = 8000;

interface ProcessFlowProps {
  /** Tool slug, as in tools-catalog. */
  tool: string;
  /** The files being processed: checked before the run, and used to name the result. */
  files: File[];
  /** Everything else the result depends on. A change retires the finished result. */
  inputs?: unknown;
  canRun: boolean;
  /** Runs once per file when `batch` is on, otherwise once, with the first file. */
  run: (file: File) => Promise<Response>;
  batch?: boolean;
  fallbackFilename: string;
  runLabel?: string;
  /** Extra info to render once the result is ready, e.g. compression stats. */
  renderResultInfo?: (res: Response) => React.ReactNode;
}

export function ProcessFlow({
  tool,
  files,
  inputs,
  canRun,
  run,
  batch = false,
  fallbackFilename,
  runLabel = "Process",
  renderResultInfo,
}: ProcessFlowProps) {
  const [lastRun, setLastRun] = useState<{ stage: Stage; files: File[]; inputs: unknown }>({ stage: "idle", files, inputs });
  const [done, setDone] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const progress = useProgress();
  const usesServer = !getTool(tool)?.local;
  const hasFiles = files.length > 0;

  // The server takes a while to start, so ask it to before it's needed.
  useEffect(() => {
    if (usesServer) wakeServer();
  }, [usesServer, hasFiles]);

  // A finished or failed run belongs to the files and settings it ran with.
  // Once those change, go back to the start instead of offering the old download.
  const stage = lastRun.files === files && lastRun.inputs === inputs ? lastRun.stage : "idle";
  const setStage = (next: Stage) => setLastRun({ stage: next, files, inputs });
  const queue = batch ? files : files.slice(0, 1);

  async function handleRun() {
    setStage("processing");
    setDone(0);
    const outcome = await runEach(queue, run, fallbackFilename, setDone);
    reportProgress("");
    setResults(outcome.results);
    setFailures(outcome.failures);
    setStage(outcome.results.length ? "done" : "error");
  }

  return (
    <div className="flex flex-col gap-4">
      <FileChecks tool={tool} files={files} />
      <AnimatePresence mode="wait">
        {stage === "idle" && (
          <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Button size="lg" disabled={!canRun} onClick={handleRun} className="w-full">
              {batch && files.length > 1 ? `${runLabel} (${files.length} files)` : runLabel}
            </Button>
          </motion.div>
        )}

        {stage === "processing" && (
          <motion.div
            key="processing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="status"
            className="flex flex-col items-center gap-3 rounded-2xl border border-neutral-200 bg-surface p-8 shadow-[var(--shadow-resting)] dark:border-neutral-800"
          >
            <Loader2 className="animate-spin text-primary-text" size={28} />
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {queue.length > 1 ? `Processing file ${done + 1} of ${queue.length}…` : "Processing your file…"}
            </p>
            {progress && <p className="text-xs text-neutral-500 dark:text-neutral-400">{progress}</p>}
            <div className="relative h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
              {queue.length > 1 ? (
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${((done + 0.5) / queue.length) * 100}%` }} />
              ) : (
                <motion.div
                  className="absolute inset-y-0 w-1/3 rounded-full bg-primary"
                  initial={{ left: "-33%" }}
                  animate={{ left: "100%" }}
                  transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
                />
              )}
            </div>
            {usesServer && <SlowStartNote key={done} />}
          </motion.div>
        )}

        {stage === "done" && (
          <motion.div
            key="done"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center gap-4 rounded-2xl border border-neutral-200 bg-surface p-8 shadow-[var(--shadow-resting)] dark:border-neutral-800"
          >
            <CheckCircle2 className="text-green-600" size={32} />
            {results.length === 1 && !failures.length ? (
              <SingleResult tool={tool} originals={batch ? [results[0].source] : files} result={results[0]} renderResultInfo={renderResultInfo} />
            ) : (
              <BatchResults tool={tool} results={results} failures={failures} renderResultInfo={renderResultInfo} />
            )}
            <ContinueWith tool={tool} results={results} />
            <button
              type="button"
              onClick={() => setStage("idle")}
              className="rounded-md text-xs text-neutral-500 transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:text-neutral-400 dark:focus-visible:ring-offset-neutral-950"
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
            role="alert"
            className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-8 shadow-[var(--shadow-resting)] dark:border-red-900 dark:bg-red-950"
          >
            <XCircle className="text-red-600" size={28} />
            {failures.length === 1 ? (
              <p className="text-center text-sm text-red-700 dark:text-red-300">{failures[0].message}</p>
            ) : (
              <FailureList failures={failures} />
            )}
            <Button variant="outline" onClick={() => setStage("idle")}>
              Try again
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SlowStartNote() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow ? (
    <p className="max-w-sm text-center text-xs text-neutral-500 dark:text-neutral-400">
      Still working. The server sleeps when it isn&apos;t used, so the first file can take up to a minute.
    </p>
  ) : null;
}

function SingleResult({ tool, originals, result, renderResultInfo }: {
  tool: string;
  originals: File[];
  result: Result;
  renderResultInfo?: (res: Response) => React.ReactNode;
}) {
  return (
    <>
      <p role="status" className="text-sm font-medium">
        Your file is ready
      </p>
      {renderResultInfo?.(result.response)}
      <Button className="max-w-full" onClick={() => downloadBlob(result.blob, result.filename)}>
        <Download size={16} className="shrink-0" />
        <span className="truncate">Download {result.filename}</span>
      </Button>
      <ResultReceipt tool={tool} originals={originals} result={result} />
    </>
  );
}

function BatchResults({ tool, results, failures, renderResultInfo }: {
  tool: string;
  results: Result[];
  failures: Failure[];
  renderResultInfo?: (res: Response) => React.ReactNode;
}) {
  const [zipping, setZipping] = useState(false);
  const total = results.length + failures.length;

  async function downloadAll() {
    setZipping(true);
    downloadBlob(await zipResults(results), `riqopdf-${tool}.zip`);
    setZipping(false);
  }

  return (
    <>
      <p role="status" className="text-sm font-medium">
        {failures.length ? `${results.length} of ${total} files are ready` : `Your ${total} files are ready`}
      </p>
      {results.length > 1 && (
        <Button onClick={downloadAll} disabled={zipping}>
          <Download size={16} />
          {zipping ? "Zipping…" : "Download all"}
        </Button>
      )}
      <ul className="flex w-full flex-col gap-2 text-sm">
        {results.map((result, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-800">
            <span className="min-w-0 flex-1 truncate">{result.filename}</span>
            <button
              type="button"
              onClick={() => downloadBlob(result.blob, result.filename)}
              aria-label={`Download ${result.filename}`}
              className="flex items-center gap-1 rounded-md text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Download size={14} /> Download
            </button>
            {renderResultInfo && <div className="w-full">{renderResultInfo(result.response)}</div>}
          </li>
        ))}
      </ul>
      {failures.length > 0 && <FailureList failures={failures} />}
    </>
  );
}

function FailureList({ failures }: { failures: Failure[] }) {
  return (
    <ul role="alert" className="flex w-full flex-col gap-2 text-sm text-red-700 dark:text-red-300">
      {failures.map((failure, i) => (
        <li key={i}>
          <strong className="font-medium">{failure.source.name}:</strong> {failure.message}
        </li>
      ))}
    </ul>
  );
}
