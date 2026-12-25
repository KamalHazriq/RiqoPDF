"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { translate } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

export const inputClass =
  "w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-neutral-800 dark:bg-neutral-900";

/** A labelled control. The child gets the id that ties it to its label. */
export function Field({ label, hint, className, children }: {
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: (props: { id: string; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-sm font-medium">
        {label}
      </label>
      {children({ id, "aria-describedby": hint ? `${id}-hint` : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, wrapperClass, ...props }: { label: ReactNode; hint?: ReactNode; wrapperClass?: string } & ComponentProps<"input">) {
  return (
    <Field label={label} hint={hint} className={wrapperClass}>
      {(ids) => <input {...ids} {...props} className={cn(inputClass, props.className)} />}
    </Field>
  );
}

export function SelectField<T extends string>({ label, hint, value, options, onChange, wrapperClass }: {
  label: ReactNode;
  hint?: ReactNode;
  value: T;
  options: readonly (readonly [value: T, label: string])[];
  onChange: (value: T) => void;
  wrapperClass?: string;
}) {
  return (
    <Field label={label} hint={hint} className={wrapperClass}>
      {(ids) => (
        <select {...ids} value={value} onChange={(e) => onChange(e.target.value as T)} className={inputClass}>
          {options.map(([option, name]) => (
            <option key={option} value={option}>
              {name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function RangeField({ label, value, onChange, unit = "", ...props }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  unit?: string;
} & Omit<ComponentProps<"input">, "value" | "onChange">) {
  return (
    <Field label={`${translate(label)}: ${value}${translate(unit)}`}>
      {(ids) => (
        <input {...ids} {...props} type="range" value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-primary" />
      )}
    </Field>
  );
}

/** A short row of options where exactly one is chosen. */
export function Choices<T extends string | number>({ label, value, options, onChange, hideLabel }: {
  label: string;
  value: T;
  options: readonly (readonly [value: T, label: ReactNode])[];
  onChange: (value: T) => void;
  hideLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className={cn("mb-2 text-sm font-medium", hideLabel && "sr-only")}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([option, text]) => (
          <label
            key={option}
            className="cursor-pointer rounded-lg border border-neutral-200 px-3 py-1.5 text-sm transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary dark:border-neutral-800 dark:has-[:checked]:border-primary"
          >
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} className="sr-only" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Checkbox({ children, checked, onChange, hint }: {
  children: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: ReactNode;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
      <span>
        {children}
        {hint && <span className="block text-xs text-neutral-500 dark:text-neutral-400">{hint}</span>}
      </span>
    </label>
  );
}

const SWATCHES = [["#111827", "Black"], ["#1d4ed8", "Blue"], ["#dc2626", "Red"], ["#15803d", "Green"], ["#808080", "Gray"]] as const; // prettier-ignore

export function ColorField({ label = "Color", value, onChange }: { label?: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      {(ids) => (
        <div className="flex flex-wrap items-center gap-2">
          {SWATCHES.map(([color, name]) => (
            <button
              key={color}
              type="button"
              aria-label={name}
              aria-pressed={value === color}
              onClick={() => onChange(color)}
              style={{ backgroundColor: color }}
              className="h-7 w-7 rounded-full border border-neutral-300 aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:border-neutral-700 dark:aria-pressed:ring-offset-neutral-950"
            />
          ))}
          <input {...ids} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-10 cursor-pointer rounded border border-neutral-200 bg-transparent dark:border-neutral-800" />
        </div>
      )}
    </Field>
  );
}

export function PagesField({ value, onChange, label = "Pages (leave empty for all)" }: { value: string; onChange: (value: string) => void; label?: string }) {
  return <TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. 1,3,5-7" inputMode="text" />;
}

const PLACES = ["top-left", "top-center", "top-right", "middle-left", "center", "middle-right", "bottom-left", "bottom-center", "bottom-right"] as const; // prettier-ignore
export type Position = (typeof PLACES)[number];

/** Pick a spot on the page from a small map of it. */
export function PositionField({ value, onChange, edgesOnly = false }: { value: Position; onChange: (value: Position) => void; edgesOnly?: boolean }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Position</legend>
      <div className="grid w-28 grid-cols-3 gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-800">
        {PLACES.map((place) => {
          const label = place.replace("-", " ");
          if (edgesOnly && !/^(top|bottom)/.test(place)) return <span key={place} aria-hidden />;
          return (
            <label
              key={place}
              title={label}
              className="flex h-8 cursor-pointer items-center justify-center rounded transition-colors hover:bg-neutral-100 has-[:checked]:bg-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-offset-2 dark:hover:bg-neutral-800 dark:has-[:checked]:bg-primary dark:has-[:focus-visible]:ring-offset-neutral-950"
            >
              <input type="radio" name={name} aria-label={label} checked={place === value} onChange={() => onChange(place)} className="sr-only" />
              <span className={cn("h-1.5 w-1.5 rounded-full", place === value ? "bg-white" : "bg-neutral-400")} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
