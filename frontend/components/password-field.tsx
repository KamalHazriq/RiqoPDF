"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field, inputClass } from "@/components/fields";

export function PasswordField({ label, hint, value, onChange, autoComplete }: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "new-password" | "off";
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} hint={hint}>
      {(ids) => (
        <div className="relative">
          <input
            {...ids}
            type={visible ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete={autoComplete}
            className={`${inputClass} pr-11`}
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-lg text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:text-white"
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      )}
    </Field>
  );
}
