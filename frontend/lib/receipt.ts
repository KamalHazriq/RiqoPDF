import { getTool } from "./tools-catalog";

export interface FileFingerprint {
  name: string;
  size: number;
  sha256: string;
}

/** Null when the page isn't on HTTPS or localhost, where browsers turn hashing off. */
export async function fingerprint(name: string, content: Blob): Promise<FileFingerprint | null> {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", await content.arrayBuffer());
  const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { name, size: content.size, sha256 };
}

function describe({ name, size, sha256 }: FileFingerprint): string {
  return `- ${name} (${size} bytes)\n  SHA-256: ${sha256}`;
}

/** A plain-text record of one run. Leaves the chosen options out: they can include passwords. */
export function receiptText(
  tool: string,
  finishedAt: Date,
  originals: FileFingerprint[],
  result: FileFingerprint,
): string {
  return [
    "RiqoPDF receipt",
    "",
    `Tool: ${getTool(tool)?.name ?? tool}`,
    `Finished: ${finishedAt.toISOString()}`,
    "",
    originals.length === 1 ? "Original:" : "Originals, in order:",
    ...originals.map(describe),
    "",
    "Result:",
    describe(result),
    "",
    "Two files with the same SHA-256 are identical. This receipt was made on your",
    "device and isn't signed or stored anywhere, so it's a personal record, not proof",
    "to someone else.",
    "",
  ].join("\n");
}
