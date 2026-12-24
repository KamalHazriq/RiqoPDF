import { ConvertTool } from "@/components/convert-tool";

export default function PdfToExcelPage() {
  return (
    <ConvertTool
      tool="pdf-to-excel"
      title="PDF to Excel"
      description="Turn tables into real cells and numbers you can calculate with. One sheet per page."
      runLabel="Convert to Excel"
      fallbackFilename="converted.xlsx"
      readsScans
    />
  );
}
