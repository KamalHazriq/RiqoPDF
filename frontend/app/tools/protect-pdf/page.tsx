"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { PasswordField } from "@/components/password-field";

export default function ProtectPdfPage() {
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");

  return (
    <ConvertTool
      tool="protect-pdf"
      title="Protect PDF"
      description="Encrypt your PDFs with a password (AES-256). The file and the password stay on your device."
      runLabel="Protect PDF"
      fallbackFilename="protected.pdf"
      fields={{ password }}
      ready={password.length >= 4 && password === repeated}
    >
      <PasswordField label="Password (at least 4 characters)" value={password} onChange={setPassword} autoComplete="new-password" />
      <PasswordField
        label="Type it again"
        value={repeated}
        onChange={setRepeated}
        autoComplete="new-password"
        hint={
          repeated && repeated !== password
            ? "The passwords don't match yet."
            : "Keep it somewhere safe. It never leaves your device, so a forgotten password can't be recovered."
        }
      />
    </ConvertTool>
  );
}
