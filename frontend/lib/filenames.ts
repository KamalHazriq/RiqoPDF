/** Characters Windows, macOS or Linux refuse in a filename, plus control characters. */
const UNSAFE = /[\u0000-\u001f\u007f<>:"/\\|?*]/g;
const MAX_BASE_LENGTH = 120;

function splitExtension(name: string): [base: string, extension: string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

/**
 * Name a result after the file it came from, so it never collides with the
 * original: "contract.pdf" + "rotated.pdf" -> "contract-rotated.pdf". Format
 * conversions just change the extension: "contract.pdf" -> "contract.docx".
 */
export function outputFilename(sourceName: string | undefined, resultName: string): string {
  const base = splitExtension(sourceName ?? "")[0]
    .replace(UNSAFE, "_")
    .slice(0, MAX_BASE_LENGTH)
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (!base) return resultName;
  const [action, extension] = splitExtension(resultName);
  return action === "converted" ? `${base}${extension}` : `${base}-${action.replaceAll("_", "-")}${extension}`;
}
