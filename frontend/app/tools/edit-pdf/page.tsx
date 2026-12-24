import { ToolPageShell } from "@/components/tool-page-shell";
import { PdfEditor } from "@/components/pdf-editor";

export default function EditPdfPage() {
  return (
    <ToolPageShell
      wide
      title="Edit PDF"
      description="Add text, drawings, highlights, shapes, and pictures right on the page. What you see is what you get in the saved file."
    >
      <PdfEditor />
    </ToolPageShell>
  );
}
