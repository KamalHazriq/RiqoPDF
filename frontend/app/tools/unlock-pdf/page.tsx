"use client";

import { useState } from "react";
import { ConvertTool } from "@/components/convert-tool";
import { PasswordField } from "@/components/password-field";

export default function UnlockPdfPage() {
  const [password, setPassword] = useState("");

  return (
    <ConvertTool
      tool="unlock-pdf"
      title="Unlock PDF"
      description="Remove the password from PDFs you own. You'll need the current password."
      runLabel="Unlock PDF"
      fallbackFilename="unlocked.pdf"
      fields={{ password }}
      ready={password.length > 0}
    >
      <PasswordField label="Current password" value={password} onChange={setPassword} autoComplete="off" />
    </ConvertTool>
  );
}
