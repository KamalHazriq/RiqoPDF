"use client";

import { useEffect, useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { Choices } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { browserAi, type Method, type SummaryLength } from "@/lib/summarize";

const LENGTHS = [
  ["short", "Short"],
  ["medium", "Medium"],
  ["long", "Long"],
] as const;

function Summary({ response, blob }: { response: Response; blob: Blob }) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    blob.text().then(setText);
  }, [blob]);

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div translate="no" className="w-full whitespace-pre-wrap rounded-xl border border-neutral-200 p-4 text-sm leading-relaxed dark:border-neutral-800">{text}</div>
      <p className="text-center text-xs text-neutral-500 dark:text-neutral-400">
        {response.headers.get("x-method") === "ai"
          ? "Written by your browser's AI, which can get things wrong. Check anything important."
          : "These sentences are word for word from the document."}
      </p>
      <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export default function SummarizePdfPage() {
  const [length, setLength] = useState<SummaryLength>("medium");
  const [method, setMethod] = useState<Method>("sentences");
  const [ai, setAi] = useState<Awaited<ReturnType<typeof browserAi>>>(null);
  useEffect(() => {
    browserAi().then(setAi);
  }, []);

  return (
    <ConvertTool
      tool="summarize-pdf"
      title="Summarize PDF"
      description="Get the main points of a long document. It's read on your device."
      runLabel="Summarize"
      fallbackFilename="summary.txt"
      fields={{ method, length }}
      readsScans
      renderResultInfo={(response, blob) => <Summary response={response} blob={blob} />}
    >
      <Choices label="Length" value={length} options={LENGTHS} onChange={setLength} />
      {ai && (
        <div className="flex flex-col gap-2">
          <Choices
            label="How"
            value={method}
            options={[
              ["sentences", "Key sentences"],
              ["ai", "Written by your browser's AI"],
            ]}
            onChange={setMethod}
          />
          {method === "ai" && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              This AI is part of your browser and works on your device, best in English.
              {ai === "download" && " Your browser has to download it first, which can take several gigabytes."}
            </p>
          )}
        </div>
      )}
    </ConvertTool>
  );
}
