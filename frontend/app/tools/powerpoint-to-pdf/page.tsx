import { ConvertTool } from "@/components/convert-tool";

export default function PowerpointToPdfPage() {
  return (
    <ConvertTool
      tool="powerpoint-to-pdf"
      title="PowerPoint to PDF"
      description="Convert presentations into PDFs."
      accept=".ppt,.pptx,.odp"
      uploadLabel="Drag & drop presentations, or click to upload (PowerPoint or OpenDocument)"
      runLabel="Convert to PDF"
      fallbackFilename="converted.pdf"
    />
  );
}
