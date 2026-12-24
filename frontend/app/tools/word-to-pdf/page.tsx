import { ConvertTool } from "@/components/convert-tool";

export default function WordToPdfPage() {
  return (
    <ConvertTool
      tool="word-to-pdf"
      title="Word to PDF"
      description="Convert Word documents into PDFs."
      accept=".doc,.docx,.odt,.rtf,.txt"
      uploadLabel="Drag & drop documents, or click to upload (Word, OpenDocument, RTF, or text)"
      runLabel="Convert to PDF"
      fallbackFilename="converted.pdf"
    />
  );
}
