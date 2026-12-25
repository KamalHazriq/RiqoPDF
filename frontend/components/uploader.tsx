"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Reorder } from "framer-motion";
import { ArrowDown, ArrowUp, FileText, GripVertical, UploadCloud, X } from "lucide-react";
import { takeHandedOff } from "@/lib/handoff";
import { cn } from "@/lib/utils";
import { getPdfThumbnail } from "@/lib/pdf-thumbnail";

interface UploaderProps {
  accept: string;
  multiple?: boolean;
  files: File[];
  onFilesChange: (files: File[]) => void;
  label?: string;
  /** Let the user drag list items to reorder them (e.g. Merge PDF's file order). */
  sortable?: boolean;
  /** Render a page-1 thumbnail per PDF instead of just the filename. */
  thumbnails?: boolean;
}

function FileThumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (file.type.startsWith("image/")) {
      const objectUrl = URL.createObjectURL(file);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL has to be released with this effect
      setUrl(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    let cancelled = false;
    getPdfThumbnail(file).then((result) => {
      if (!cancelled) setUrl(result);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  return (
    <div className="flex h-10 w-8 shrink-0 items-center justify-center overflow-hidden rounded border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <FileText size={14} className="text-neutral-400" />
      )}
    </div>
  );
}

/** The same check the browser's file picker makes for `accept`. */
function accepts(accept: string, file: File): boolean {
  return accept.split(",").some((rule) => {
    const wanted = rule.trim().toLowerCase();
    if (wanted.startsWith(".")) return file.name.toLowerCase().endsWith(wanted);
    if (wanted.endsWith("/*")) return file.type.startsWith(wanted.slice(0, -1));
    // Some systems report no type at all; the tool itself then has the last word.
    return file.type === wanted || (!file.type && (wanted !== "application/pdf" || /\.pdf$/i.test(file.name)));
  });
}

const keys = new WeakMap<File, number>();
let lastKey = 0;
/** The same file can be added twice, so its name can't be its key. */
function keyOf(file: File): number {
  if (!keys.has(file)) keys.set(file, ++lastKey);
  return keys.get(file)!;
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-400 dark:hover:text-white"
    >
      {children}
    </button>
  );
}

export function Uploader({
  accept,
  multiple = false,
  files,
  onFilesChange,
  label,
  sortable = false,
  thumbnails = false,
}: UploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [refused, setRefused] = useState(0);

  function addFiles(list: ArrayLike<File> | null) {
    if (!list?.length) return;
    // A dropped file skips the picker's own filter, so check it here.
    const incoming = Array.from(list).filter((file) => accepts(accept, file));
    setRefused(list.length - incoming.length);
    if (!incoming.length) return;
    onFilesChange(multiple ? [...files, ...incoming] : incoming.slice(0, 1));
  }

  // The result of another tool, if that's where the user came from.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the files wait outside React
    addFiles(takeHandedOff());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    addFiles(e.dataTransfer.files);
  }

  function removeFile(index: number) {
    onFilesChange(files.filter((_, i) => i !== index));
  }

  function moveFile(from: number, to: number) {
    const next = [...files];
    next.splice(to, 0, ...next.splice(from, 1));
    onFilesChange(next);
  }

  const itemClass =
    "flex items-center gap-2 rounded-lg border border-neutral-200 bg-surface px-3 py-2 text-sm dark:border-neutral-800";

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={cn(
          "relative flex items-center justify-center gap-2 rounded-xl border-2 border-dashed text-center transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/40",
          // Once there's a file, make room for the work itself.
          files.length ? "p-3" : "flex-col p-10",
          dragActive
            ? "border-primary bg-primary-tint"
            : "border-neutral-200 hover:border-primary/50 dark:border-neutral-800 dark:hover:border-neutral-600",
        )}
      >
        <UploadCloud className={cn(dragActive ? "text-primary-text" : "text-neutral-400")} size={files.length ? 18 : 28} />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          // Stretched over the whole drop zone, so a click anywhere works.
          className="text-sm text-neutral-600 after:absolute after:inset-0 after:cursor-pointer focus-visible:outline-none dark:text-neutral-300"
        >
          {!files.length ? (label ?? "Drag & drop or click to upload") : multiple ? "Add more files" : "Choose a different file"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          tabIndex={-1}
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = ""; // Otherwise picking a file you just removed does nothing.
          }}
        />
      </div>

      <p role="status" className="text-sm text-red-700 empty:hidden dark:text-red-300">
        {refused > 0 && `${refused === 1 ? "One file was" : `${refused} files were`} skipped: this tool can't open that type.`}
      </p>

      {sortable && files.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onFilesChange([...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })))}
            className="rounded-md text-xs text-neutral-500 transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-neutral-400"
          >
            Sort by name
          </button>
        </div>
      )}

      {files.length > 0 && sortable && (
        <Reorder.Group
          as="ul"
          axis="y"
          values={files}
          onReorder={onFilesChange}
          className="flex flex-col gap-2"
        >
          {files.map((file, i) => (
            <Reorder.Item as="li" key={keyOf(file)} value={file} className={cn(itemClass, "cursor-grab active:cursor-grabbing")}>
              <GripVertical size={14} className="shrink-0 text-neutral-300 dark:text-neutral-600" />
              {thumbnails && <FileThumbnail file={file} />}
              <span translate="no" className="truncate">
                {file.name}
              </span>
              <span className="ml-auto flex shrink-0 items-center">
                <IconButton label={`Move ${file.name} up`} disabled={i === 0} onClick={() => moveFile(i, i - 1)}>
                  <ArrowUp size={15} />
                </IconButton>
                <IconButton label={`Move ${file.name} down`} disabled={i === files.length - 1} onClick={() => moveFile(i, i + 1)}>
                  <ArrowDown size={15} />
                </IconButton>
                <IconButton label={`Remove ${file.name}`} onClick={() => removeFile(i)}>
                  <X size={16} />
                </IconButton>
              </span>
            </Reorder.Item>
          ))}
        </Reorder.Group>
      )}

      {files.length > 0 && !sortable && (
        <ul className="flex flex-col gap-2">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className={itemClass}>
              {thumbnails && <FileThumbnail file={file} />}
              <span translate="no" className="truncate">
                {file.name}
              </span>
              <span className="ml-auto shrink-0">
                <IconButton label={`Remove ${file.name}`} onClick={() => removeFile(i)}>
                  <X size={16} />
                </IconButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
