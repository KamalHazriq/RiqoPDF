"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Eraser } from "lucide-react";
import { Checkbox, Choices, ColorField, TextField } from "@/components/fields";
import { Uploader } from "@/components/uploader";
import { Button } from "@/components/ui/button";
import { IMAGE_ACCEPT } from "@/lib/images";
import { HANDWRITING, trimInk, typedSignature, uploadedSignature, type SignatureImage } from "@/lib/signature-image";

type Mode = "draw" | "type" | "upload";
type Point = { x: number; y: number }; // shares of the pad, so it survives a resize

const PAD_SCALE = 3; // Sharp in print.

function paint(canvas: HTMLCanvasElement, strokes: Point[][], color: string) {
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * PAD_SCALE;
  canvas.height = height * PAD_SCALE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(PAD_SCALE, PAD_SCALE);
  ctx.lineWidth = 2.6;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  for (const stroke of strokes) {
    const points = stroke.map(({ x, y }) => [x * width, y * height]);
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    // Curves through the midpoints: smoother than joining the dots.
    for (let i = 1; i < points.length - 1; i++) {
      ctx.quadraticCurveTo(points[i][0], points[i][1], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
    }
    ctx.lineTo(points.at(-1)![0], points.at(-1)![1]);
    ctx.stroke();
  }
}

/** Make a signature by drawing, typing, or uploading one. */
export function SignaturePad({ onChange }: { onChange: (signature: SignatureImage | null) => void }) {
  const [mode, setMode] = useState<Mode>("draw");
  const [color, setColor] = useState("#111827");
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [name, setName] = useState("");
  const [upload, setUpload] = useState<File[]>([]);
  const [clearPaper, setClearPaper] = useState(true);
  const [uploadError, setUploadError] = useState(false);
  const pad = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    if (mode === "draw" && pad.current) {
      paint(pad.current, strokes, color);
      // Preparing the picture is slow, so do it between strokes.
      if (!drawing.current) onChange(strokes.length ? trimInk(pad.current) : null);
    } else if (mode === "type") {
      onChange(name.trim() ? typedSignature(name.trim(), color) : null);
    } else if (mode === "upload") {
      let cancelled = false;
      const report = (signature: SignatureImage | null, failed = false) => {
        if (cancelled) return;
        onChange(signature);
        setUploadError(failed);
      };
      if (upload[0]) uploadedSignature(upload[0], clearPaper).then((signature) => report(signature, !signature), () => report(null, true));
      else report(null);
      return () => {
        cancelled = true;
      };
    }
    // `onChange` is a state setter in every use, so it never changes.
  }, [mode, color, strokes, name, upload, clearPaper, onChange]);

  function point(e: PointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  }

  function endStroke() {
    drawing.current = false;
    setStrokes((current) => [...current]);
  }

  return (
    <div className="flex flex-col gap-4">
      <Choices
        label="Your signature"
        value={mode}
        onChange={setMode}
        options={[
          ["draw", "Draw"],
          ["type", "Type"],
          ["upload", "Upload"],
        ]}
      />
      {mode === "draw" && (
        <div>
          <canvas
            ref={pad}
            role="img"
            aria-label="Signature pad. Draw here with a mouse, pen, or finger. To use the keyboard, choose Type."
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drawing.current = true;
              const start = point(e);
              setStrokes((current) => [...current, [start]]);
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              const next = point(e);
              setStrokes((current) => [...current.slice(0, -1), [...current.at(-1)!, next]]);
            }}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            className="h-36 w-full cursor-crosshair touch-none rounded-xl border border-neutral-200 bg-white dark:border-neutral-800"
          />
          <div className="mt-2 flex items-center justify-between">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Sign with your mouse or finger</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => setStrokes([])} disabled={!strokes.length}>
              <Eraser size={14} />
              Clear
            </Button>
          </div>
        </div>
      )}
      {mode === "type" && (
        <TextField
          label="Your name or initials"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          style={{ fontFamily: HANDWRITING }}
          className="py-3 text-2xl italic"
        />
      )}
      {mode === "upload" && (
        <div className="flex flex-col gap-3">
          <Uploader accept={IMAGE_ACCEPT} files={upload} onFilesChange={setUpload} label="Upload a picture of your signature" />
          <Checkbox checked={clearPaper} onChange={setClearPaper} hint="Turn this off for a stamp or logo with light colours.">
            Remove the paper behind it
          </Checkbox>
          {uploadError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              Couldn&apos;t find a signature in this picture. Try a clearer photo, or turn off &quot;Remove the paper&quot;.
            </p>
          )}
        </div>
      )}
      {mode !== "upload" && <ColorField label="Ink" value={color} onChange={setColor} />}
    </div>
  );
}
