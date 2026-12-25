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
      description="Remove the password from PDFs you own. The file and the password stay on your device."
      runLabel="Unlock PDF"
      fallbackFilename="unlocked.pdf"
      fields={{ password }}
    >
      <PasswordField
        label="Current password"
        value={password}
        onChange={setPassword}
        autoComplete="off"
        hint="Leave this empty if the PDF opens without a password but won't let you print or copy."
      />
    </ConvertTool>
  );
}
