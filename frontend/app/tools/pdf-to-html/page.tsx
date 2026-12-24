import { ConvertTool } from "@/components/convert-tool";

export default function PdfToHtmlPage() {
  return (
    <ConvertTool
      tool="pdf-to-html"
      title="PDF to HTML"
      description="Get one self-contained web page with headings, lists, tables, links, and pictures."
      runLabel="Convert to HTML"
      fallbackFilename="converted.html"
      readsScans
    />
  );
}
