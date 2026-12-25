"use client";

import { useEffect, useState } from "react";
import { ToolLinks, toolsFor } from "@/components/continue-with";
import { ToolPageShell } from "@/components/tool-page-shell";
import { Uploader } from "@/components/uploader";
import { onOpenedFiles } from "@/lib/opened-files";

/** Where files land that were shared from another app, or opened with RiqoPDF. */
export default function OpenPage() {
  const [files, setFiles] = useState<File[]>([]);
  const tools = toolsFor(files);

  useEffect(() => onOpenedFiles(setFiles), []);

  return (
    <ToolPageShell title="What would you like to do?" description="Pick a tool for your files. Nothing happens to them until you do.">
      <div className="flex flex-col gap-6">
        <Uploader accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.html,.htm" multiple files={files} onFilesChange={setFiles} />
        {files.length > 0 && !tools.length && (
          <p role="status" className="text-center text-sm text-neutral-500 dark:text-neutral-400">
            These files need different tools. Keep one kind to go on.
          </p>
        )}
        <ToolLinks tools={tools} files={() => files} />
      </div>
    </ToolPageShell>
  );
}
