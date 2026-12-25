import {
  Archive,
  ClipboardList,
  Code2,
  Crop,
  EyeOff,
  FileCode,
  FileText,
  GitCompare,
  Globe,
  Hash,
  Image,
  ImagePlus,
  Languages,
  Layers,
  ListOrdered,
  Lock,
  Minimize2,
  Pencil,
  PenTool,
  Presentation,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  Sheet,
  Sparkles,
  Stamp,
  Unlock,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type ToolStatus = "available" | "coming-soon";

export interface Tool {
  slug: string;
  name: string;
  description: string;
  icon: LucideIcon;
  status: ToolStatus;
  /** True when the tool runs entirely in the browser — no upload, works on the static site. */
  local?: boolean;
}

export interface ToolCategory {
  name: string;
  tools: Tool[];
}

export const CATEGORIES: ToolCategory[] = [
  {
    name: "Organize PDF",
    tools: [
      { slug: "merge-pdf", local: true, name: "Merge PDF", description: "Combine multiple PDFs into one document.", icon: Layers, status: "available" },
      { slug: "split-pdf", local: true, name: "Split PDF", description: "Pick pages, or cut by range, count, or file size.", icon: Scissors, status: "available" },
      { slug: "organize-pdf", local: true, name: "Organize PDF", description: "Reorder, rotate, duplicate, or delete pages.", icon: ListOrdered, status: "available" },
      { slug: "rotate-pdf", local: true, name: "Rotate PDF", description: "Turn whole files or single pages upright.", icon: RotateCw, status: "available" },
      { slug: "crop-pdf", local: true, name: "Crop PDF", description: "Drag a box around what you want to keep.", icon: Crop, status: "available" },
      { slug: "page-numbers", local: true, name: "Page Numbers", description: "Number pages in any style and spot, with a live preview.", icon: Hash, status: "available" },
    ],
  },
  {
    name: "Optimize PDF",
    tools: [
      { slug: "compress-pdf", local: true, name: "Compress PDF", description: "Make files smaller, or hit an exact size limit.", icon: Minimize2, status: "available" },
      { slug: "repair-pdf", local: true, name: "Repair PDF", description: "Fix corrupted PDFs and recover readable pages.", icon: Wrench, status: "available" },
      { slug: "pdf-to-pdfa", name: "PDF to PDF/A", description: "Make an archive copy that lasts for decades.", icon: Archive, status: "available" },
    ],
  },
  {
    name: "Convert PDF",
    tools: [
      { slug: "pdf-to-word", local: true, name: "PDF to Word", description: "Editable documents, with tables and pictures kept.", icon: FileText, status: "available" },
      { slug: "pdf-to-excel", local: true, name: "PDF to Excel", description: "Tables become real cells and numbers.", icon: Sheet, status: "available" },
      { slug: "pdf-to-powerpoint", local: true, name: "PDF to PowerPoint", description: "Slides with editable text.", icon: Presentation, status: "available" },
      { slug: "word-to-pdf", name: "Word to PDF", description: "Convert Word, OpenDocument, RTF, or text files.", icon: FileText, status: "available" },
      { slug: "excel-to-pdf", name: "Excel to PDF", description: "Convert Excel, OpenDocument, or CSV files.", icon: Sheet, status: "available" },
      { slug: "powerpoint-to-pdf", name: "PowerPoint to PDF", description: "Convert PowerPoint or OpenDocument slides.", icon: Presentation, status: "available" },
      { slug: "pdf-to-jpg", local: true, name: "PDF to JPG", description: "Save pages as JPG or PNG, or pull out the pictures.", icon: Image, status: "available" },
      { slug: "jpg-to-pdf", local: true, name: "JPG to PDF", description: "Turn photos and pictures into a PDF.", icon: ImagePlus, status: "available" },
      { slug: "html-to-pdf", local: true, name: "Web Page to PDF", description: "Save a page or an HTML file, exactly as it looks.", icon: Globe, status: "available" },
      { slug: "pdf-to-html", local: true, name: "PDF to HTML", description: "Get one self-contained web page.", icon: Code2, status: "available" },
      { slug: "pdf-to-markdown", local: true, name: "PDF to Markdown", description: "Clean Markdown with headings, lists, and tables.", icon: FileCode, status: "available" },
    ],
  },
  {
    name: "Edit PDF",
    tools: [
      { slug: "edit-pdf", local: true, name: "Edit PDF", description: "Add text, drawings, shapes, highlights, and pictures.", icon: Pencil, status: "available" },
      { slug: "watermark", local: true, name: "Watermark", description: "Stamp text or a logo, with a live preview.", icon: Stamp, status: "available" },
      { slug: "redact-pdf", local: true, name: "Redact PDF", description: "Permanently remove text, pictures, or areas.", icon: EyeOff, status: "available" },
      { slug: "pdf-forms", local: true, name: "PDF Forms", description: "Fill in forms, or make a PDF fillable.", icon: ClipboardList, status: "available" },
      { slug: "sign-pdf", local: true, name: "Sign PDF", description: "Draw, type, or upload a signature and place it.", icon: PenTool, status: "available" },
    ],
  },
  {
    name: "PDF Security",
    tools: [
      { slug: "protect-pdf", local: true, name: "Protect PDF", description: "Add password encryption.", icon: Lock, status: "available" },
      { slug: "unlock-pdf", local: true, name: "Unlock PDF", description: "Remove a password you own.", icon: Unlock, status: "available" },
      { slug: "compare-pdf", local: true, name: "Compare PDF", description: "See what changed between two versions.", icon: GitCompare, status: "available" },
    ],
  },
  {
    name: "PDF Intelligence",
    tools: [
      { slug: "scan-to-pdf", local: true, name: "Scan to PDF", description: "Photograph paper and get a flat, clean PDF.", icon: ScanLine, status: "available" },
      { slug: "ocr-pdf", local: true, name: "OCR PDF", description: "Turn scanned PDFs into searchable text.", icon: ScanText, status: "available" },
      { slug: "summarize-pdf", local: true, name: "Summarize PDF", description: "Get the main points of a long document.", icon: Sparkles, status: "available" },
      { slug: "translate-pdf", local: true, name: "Translate PDF", description: "The same pages in another language.", icon: Languages, status: "available" },
    ],
  },
];

export const ALL_TOOLS: Tool[] = CATEGORIES.flatMap((c) => c.tools);

export function getTool(slug: string): Tool | undefined {
  return ALL_TOOLS.find((t) => t.slug === slug);
}

/** On the device, with the same code the server has. The server is there for devices that can't. */
export const SHARED_TOOLS = ["compress-pdf", "repair-pdf", "redact-pdf", "pdf-to-word", "pdf-to-excel", "pdf-to-powerpoint", "pdf-to-html", "pdf-to-markdown"];
/** These use parts of the same code, but the server doesn't have the rest. */
export const PYTHON_TOOLS = ["summarize-pdf", "translate-pdf"];
