"use client";

import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type PointerEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Camera, ImagePlus, RotateCw, Trash2 } from "lucide-react";
import { Choices, SelectField } from "@/components/fields";
import { TileButton } from "@/components/page-organizer";
import { ProcessFlow } from "@/components/process-flow";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Button } from "@/components/ui/button";
import { callTool } from "@/lib/api";
import { toFormData } from "@/lib/form-data";
import { IMAGE_ACCEPT } from "@/lib/images";
import { WHOLE_PHOTO, findPaper, loadPhoto, makePage, toJpeg, type Corners, type Look, type PaperSize } from "@/lib/scan";
import { cn } from "@/lib/utils";

interface Scan {
  id: number;
  photo: HTMLCanvasElement;
  photoUrl: string;
  corners: Corners;
  look: Look | "photo";
  turns: number;
}

const LOOKS = [
  ["color", "Clean color"],
  ["grey", "Grayscale"],
  ["ink", "Black and white"],
  ["photo", "Untouched"],
] as const;

const CORNER_NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];

let lastId = 0;

export default function ScanToPdfPage() {
  const [scans, setScans] = useState<Scan[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<"a4" | "letter" | "fit">("a4");
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const selected = scans.find((scan) => scan.id === selectedId) ?? null;
  const paper = pageSize === "fit" ? undefined : pageSize;
  // ProcessFlow names the result after this and counts it as the input.
  const [source] = useState(() => [new File([], "scan.pdf")]);

  async function addPhotos(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setAdding(true);
    setError(null);
    const added: Scan[] = [];
    for (const file of files) {
      try {
        const photo = await loadPhoto(file);
        added.push({ id: ++lastId, photo, photoUrl: photo.toDataURL("image/jpeg", 0.8), corners: findPaper(photo), look: scans.at(-1)?.look ?? "color", turns: 0 });
      } catch {
        setError(`Couldn't open ${file.name}. Save it as a JPG or PNG and try again.`);
      }
    }
    setScans((current) => [...current, ...added]);
    if (added.length) setSelectedId(added[0].id);
    setAdding(false);
  }

  const change = (id: number, patch: Partial<Scan>) => setScans((current) => current.map((scan) => (scan.id === id ? { ...scan, ...patch } : scan)));

  function move(index: number, by: number) {
    const next = [...scans];
    next.splice(index + by, 0, ...next.splice(index, 1));
    setScans(next);
  }

  return (
    <ToolPageShell wide title="Scan to PDF" description="Photograph paper with your phone and get a flat, clean PDF. Shadows and slanted edges are fixed on your device.">
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={() => camera.current?.click()} disabled={adding}>
          <Camera size={18} />
          Take a photo
        </Button>
        <Button size="lg" variant="outline" onClick={() => picker.current?.click()} disabled={adding}>
          <ImagePlus size={18} />
          Choose photos
        </Button>
        {/* On a phone, "capture" opens the camera. Computers show the file picker. */}
        <PhotoInput ref={camera} label="Camera" capture="environment" onPick={addPhotos} />
        <PhotoInput ref={picker} label="Photos" multiple onPick={addPhotos} />
      </div>
      <div role="status" className="mt-3 text-sm">
        {adding && <p className="text-neutral-500 dark:text-neutral-400">Finding the paper in your photo…</p>}
        {error && <p className="text-red-700 dark:text-red-300">{error}</p>}
      </div>

      {selected && (
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <CornerEditor scan={selected} onChange={(corners) => change(selected.id, { corners })} />
          <div className="flex flex-col gap-5">
            <Choices label="Look" value={selected.look} onChange={(look) => change(selected.id, { look })} options={LOOKS} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => change(selected.id, { turns: selected.turns + 1 })}>
                <RotateCw size={14} />
                Turn
              </Button>
              <Button variant="outline" size="sm" onClick={() => change(selected.id, { corners: WHOLE_PHOTO })}>
                Use the whole photo
              </Button>
              {scans.length > 1 && (
                <Button variant="outline" size="sm" onClick={() => setScans(scans.map((scan) => ({ ...scan, look: selected.look })))}>
                  Same look for all pages
                </Button>
              )}
            </div>
            <PagePicture scan={selected} paper={paper} className="max-h-[28rem] self-start" />
          </div>
        </div>
      )}

      {scans.length > 0 && (
        <>
          <ol aria-label="Pages" className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
            {scans.map((scan, i) => (
              <li key={scan.id} className={cn("rounded-xl border bg-surface shadow-[var(--shadow-resting)]", scan.id === selectedId ? "border-primary" : "border-neutral-200 dark:border-neutral-800")}>
                <button
                  type="button"
                  aria-label={`Edit page ${i + 1}`}
                  aria-current={scan.id === selectedId}
                  onClick={() => setSelectedId(scan.id)}
                  className="flex aspect-square w-full items-center justify-center rounded-t-xl p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <PagePicture scan={scan} paper={paper} className="max-h-full" />
                </button>
                <div className="flex items-center justify-center pb-2">
                  <TileButton label={`Move page ${i + 1} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowLeft size={15} />
                  </TileButton>
                  <TileButton label={`Move page ${i + 1} later`} disabled={i === scans.length - 1} onClick={() => move(i, 1)}>
                    <ArrowRight size={15} />
                  </TileButton>
                  <TileButton
                    label={`Delete page ${i + 1}`}
                    onClick={() => {
                      const rest = scans.filter((other) => other.id !== scan.id);
                      setScans(rest);
                      if (scan.id === selectedId) setSelectedId((rest[i] ?? rest.at(-1))?.id ?? null);
                    }}
                  >
                    <Trash2 size={15} />
                  </TileButton>
                </div>
              </li>
            ))}
          </ol>
          <div className="mx-auto mt-8 flex max-w-2xl flex-col gap-6">
            <SelectField
              label="Page size"
              value={pageSize}
              onChange={setPageSize}
              options={[
                ["a4", "A4"],
                ["letter", "US Letter"],
                ["fit", "Same as the scan"],
              ]}
            />
            <ProcessFlow
              tool="scan-to-pdf"
              files={source}
              inputs={scans.length + pageSize + scans.map((scan) => JSON.stringify([scan.id, scan.corners, scan.look, scan.turns])).join()}
              canRun
              fallbackFilename="scan.pdf"
              runLabel={`Create PDF with ${scans.length} ${scans.length === 1 ? "page" : "pages"}`}
              run={async () => {
                const files: File[] = [];
                for (const scan of scans) files.push(await toJpeg(makePage(scan.photo, scan.corners, scan.look, scan.turns, paper), "page.jpg"));
                return callTool("scan-to-pdf", toFormData({ files, page_size: pageSize }));
              }}
              renderResultInfo={() => (
                <p className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                  Want to search or copy its text? Run it through{" "}
                  <Link href="/tools/ocr-pdf" className="text-primary-text underline underline-offset-2">
                    OCR PDF
                  </Link>{" "}
                  next.
                </p>
              )}
            />
          </div>
        </>
      )}
    </ToolPageShell>
  );
}

function PhotoInput({ label, onPick, ...props }: { label: string; onPick: (files: FileList | null) => Promise<void> } & ComponentProps<"input">) {
  return (
    <input
      {...props}
      type="file"
      accept={IMAGE_ACCEPT}
      aria-label={label}
      tabIndex={-1}
      className="hidden"
      onChange={async (e) => {
        const input = e.currentTarget;
        await onPick(input.files);
        input.value = ""; // So the same photo can be picked again.
      }}
    />
  );
}

/** The finished page, a moment after the last change. */
function PagePicture({ scan, paper, className }: { scan: Scan; paper?: PaperSize; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const { photo, corners, look, turns } = scan;
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      // A small copy is enough to look at, and fast enough to follow a drag.
      const shrink = Math.min(1, 1100 / Math.max(photo.width, photo.height));
      const small = document.createElement("canvas");
      [small.width, small.height] = [photo.width * shrink, photo.height * shrink];
      const context = small.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(photo, 0, 0, small.width, small.height);
      const page = makePage(small, corners, look, turns, paper);
      if (!cancelled) setUrl(page.toDataURL("image/jpeg", 0.85));
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [photo, corners, look, turns, paper]);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="The finished page" className={cn("max-w-full border border-neutral-200 object-contain dark:border-neutral-700", className)} />
  ) : (
    <div className="aspect-[210/297] w-24 animate-pulse rounded bg-neutral-200 motion-reduce:animate-none dark:bg-neutral-800" />
  );
}

/** The photo, with a handle on each corner of the paper. */
function CornerEditor({ scan, onChange }: { scan: Scan; onChange: (corners: Corners) => void }) {
  const area = useRef<HTMLDivElement>(null);
  const { corners, photo } = scan;

  function place(index: number, x: number, y: number) {
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    onChange(corners.map((corner, i) => (i === index ? { x: clamp(x), y: clamp(y) } : corner)) as Corners);
  }

  function drag(e: PointerEvent, index: number) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const rect = area.current!.getBoundingClientRect();
    place(index, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }

  function nudge(e: KeyboardEvent, index: number) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const size = e.shiftKey ? 0.05 : 0.005;
    place(index, corners[index].x + step[0] * size, corners[index].y + step[1] * size);
  }

  return (
    <div>
      <p className="mb-2 text-sm text-neutral-500 dark:text-neutral-400">Drag the dots to the corners of the paper.</p>
      <div ref={area} className="relative" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={scan.photoUrl} alt="Your photo" draggable={false} className="h-full w-full select-none rounded-lg" />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <polygon points={corners.map(({ x, y }) => `${x},${y}`).join(" ")} className="fill-primary/15 stroke-primary" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
        {corners.map((corner, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${CORNER_NAMES[i]} corner. Use the arrow keys to move it.`}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => drag(e, i)}
            onKeyDown={(e) => nudge(e, i)}
            className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
            style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
          >
            <span className="h-5 w-5 rounded-full border-[3px] border-primary bg-white shadow" />
          </button>
        ))}
      </div>
    </div>
  );
}
