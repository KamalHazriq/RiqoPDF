import { ConvertTool } from "@/components/convert-tool";

export default function PdfToMarkdownPage() {
  return (
    <ConvertTool
      tool="pdf-to-markdown"
      title="PDF to Markdown"
      description="Get clean Markdown with headings, lists, tables, and links. Pictures are left out."
      runLabel="Convert to Markdown"
      fallbackFilename="converted.md"
      readsScans
    />
  );
}
