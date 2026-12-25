import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Result } from "@/lib/batch";
import { handOff } from "@/lib/handoff";
import { ALL_TOOLS, getTool, type Tool } from "@/lib/tools-catalog";

/** Tools that start from something other than a PDF, or don't make sense on a finished one. */
const NOT_FOR_PDFS = new Set(["html-to-pdf", "word-to-pdf", "excel-to-pdf", "powerpoint-to-pdf", "jpg-to-pdf", "scan-to-pdf", "repair-pdf", "unlock-pdf"]);
/** The usual next steps, most useful first. */
const FAVORITES = ["compress-pdf", "sign-pdf", "merge-pdf", "protect-pdf", "organize-pdf"];
const FAVORITES_SHOWN = 4;

function nextTools(tool: string, results: Result[]): Tool[] {
  const available = ALL_TOOLS.filter(({ slug, status }) => status === "available" && slug !== tool);
  if (results.every(({ filename }) => /\.(jpe?g|png)$/i.test(filename))) return available.filter(({ slug }) => slug === "jpg-to-pdf");
  // Nothing can open a file that was just locked.
  if (tool === "protect-pdf" || !results.every(({ filename }) => /\.pdf$/i.test(filename))) return [];
  return available.filter(({ slug }) => !NOT_FOR_PDFS.has(slug));
}

/** What a file from outside can be opened with. Here a locked or damaged PDF makes sense too. */
export function toolsFor(files: File[]): Tool[] {
  const extensions = new Set(files.map(({ name }) => name.toLowerCase().split(".").pop()!));
  const every = (pattern: RegExp) => files.length > 0 && [...extensions].every((extension) => pattern.test(extension));
  const pick = (...slugs: string[]) => slugs.map((slug) => getTool(slug)!);
  if (every(/^pdf$/)) {
    return ALL_TOOLS.filter(({ slug, status }) => status === "available" && (!NOT_FOR_PDFS.has(slug) || ["unlock-pdf", "repair-pdf"].includes(slug)));
  }
  if (every(/^(jpe?g|png|webp)$/)) return pick("jpg-to-pdf", "scan-to-pdf");
  if (every(/^html?$/)) return pick("html-to-pdf");
  if (every(/^docx$/)) return pick("word-to-pdf");
  if (every(/^xlsx$/)) return pick("excel-to-pdf");
  if (every(/^pptx$/)) return pick("powerpoint-to-pdf");
  return [];
}

const asFiles = (results: Result[]) => results.map(({ blob, filename }) => new File([blob], filename, { type: blob.type }));

export function ToolLinks({ tools, files }: { tools: Tool[]; files: () => File[] }) {
  return (
    <ul className="flex flex-wrap justify-center gap-2">
      {tools.map(({ slug, name }) => (
        <li key={slug}>
          <Link
            href={`/tools/${slug}`}
            onClick={() => handOff(files())}
            className="block rounded-lg border border-neutral-200 px-3 py-1.5 text-sm transition-colors hover:border-primary/50 hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-neutral-800"
          >
            {name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Take the result straight to another tool, without downloading and uploading it again. */
export function ContinueWith({ tool, results }: { tool: string; results: Result[] }) {
  const tools = nextTools(tool, results);
  if (!tools.length) return null;
  const favorites = FAVORITES.flatMap((slug) => tools.filter((t) => t.slug === slug)).slice(0, FAVORITES_SHOWN);
  const shown = favorites.length ? favorites : tools;
  const others = tools.filter((t) => !shown.includes(t));

  return (
    <nav aria-label="Continue with another tool" className="flex w-full flex-col items-center gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <p className="flex items-center gap-1 text-sm text-neutral-500 dark:text-neutral-400">
        Continue with <ArrowRight size={14} />
      </p>
      <ToolLinks tools={shown} files={() => asFiles(results)} />
      {others.length > 0 && (
        <details className="w-full text-center">
          <summary className="inline-block cursor-pointer rounded-md text-xs text-neutral-500 hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-neutral-400">
            More tools
          </summary>
          <div className="mt-3">
            <ToolLinks tools={others} files={() => asFiles(results)} />
          </div>
        </details>
      )}
    </nav>
  );
}
