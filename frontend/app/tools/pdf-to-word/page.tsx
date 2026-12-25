import { ConvertTool } from "@/components/convert-tool";

export default function PdfToWordPage() {
  return (
    <ConvertTool
      tool="pdf-to-word"
      title="PDF to Word"
      description="Get an editable Word document that keeps the layout, tables, pictures, and styles."
      runLabel="Convert to Word"
      fallbackFilename="converted.docx"
      readsScans
    />
  );
}
