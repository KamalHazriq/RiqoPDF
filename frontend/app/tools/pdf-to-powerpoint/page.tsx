import { ConvertTool } from "@/components/convert-tool";

export default function PdfToPowerpointPage() {
  return (
    <ConvertTool
      tool="pdf-to-powerpoint"
      title="PDF to PowerPoint"
      description="Turn each page into a slide with editable text and separate pictures."
      runLabel="Convert to PowerPoint"
      fallbackFilename="converted.pptx"
      readsScans
    />
  );
}
