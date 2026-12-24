"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { clientEngines } from "@/lib/client-tools";
import { openPdfForPreview, renderPageImage } from "@/lib/pdf-thumbnail";

/** Long enough that typing a word redraws once or twice, not per letter. */
const DELAY_MS = 200;

interface LivePreviewProps {
  file: File;
  /** The tool that runs in the browser. */
  tool: string;
  /** Which pages to show, 0-based. Only these are processed, so long documents stay fast. */
  pages: number[];
  fields: Record<string, string | File>;
}

/** What the result will look like, made by the real tool from a few pages. */
export function LivePreview({ file, tool, pages, fields }: LivePreviewProps) {
  const excerpt = useRef<{ file: File; pages: string; bytes: Promise<Blob> } | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const pageKey = pages.join(",");
  const image = Object.values(fields).find((value) => value instanceof File);
  const fieldKey = JSON.stringify(fields);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (excerpt.current?.file !== file || excerpt.current.pages !== pageKey) {
          const pick = new FormData();
          pick.append("file", file);
          pick.append("mode", "pages");
          pick.append("pages", pageKey.split(",").map((page) => Number(page) + 1).join(","));
          excerpt.current = { file, pages: pageKey, bytes: clientEngines["split-pdf"](pick).then((res) => res.blob()) };
        }
        const data = new FormData();
        data.append("file", new File([await excerpt.current.bytes], "preview.pdf", { type: "application/pdf" }));
        for (const [name, value] of Object.entries(JSON.parse(fieldKey) as Record<string, string>)) {
          data.append(name, typeof value === "string" ? value : image!);
        }
        const result = await (await clientEngines[tool](data)).blob();
        if (cancelled) return;
        const doc = await openPdfForPreview(new File([result], "preview.pdf"));
        const rendered: string[] = [];
        for (let page = 1; page <= doc.numPages; page++) rendered.push(await renderPageImage(doc, page, 900));
        doc.destroy();
        if (cancelled) return;
        setImages(rendered);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "No preview for these settings.");
      }
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [file, tool, pageKey, fieldKey, image]);

  return (
    <figure className="flex flex-col gap-2">
      <div className="flex justify-center gap-3 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
        {images.length ? (
          images.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt={`Preview of page ${pages[i] + 1}`} className="max-h-[32rem] min-w-0 border border-neutral-200 bg-white object-contain dark:border-neutral-700" />
          ))
        ) : (
          <div className="aspect-[210/297] w-full max-w-xs animate-pulse rounded bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-800" />
        )}
      </div>
      <figcaption role="status" className="text-center text-xs text-neutral-500 dark:text-neutral-400">
        {error ?? `Preview of ${pages.length === 1 ? `page ${pages[0] + 1}` : `pages ${pages.map((page) => page + 1).join(" and ")}`}`}
      </figcaption>
    </figure>
  );
}
