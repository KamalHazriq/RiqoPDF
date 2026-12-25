import type { QpdfInstance } from "@neslinesli93/qpdf-wasm";
import { ApiError } from "./api";
import { openPdfForPreview } from "./pdf-thumbnail";
import { VENDOR } from "./vendor";

/** qpdf's exit codes: 3 means it worked, with warnings about the original. */
const SUCCESS = [0, 3];

async function qpdf(file: File, args: string[]) {
  const { default: createModule } = await import("@neslinesli93/qpdf-wasm");
  // A fresh copy each time: qpdf is a command, not made to run twice.
  const instance = (await createModule({ locateFile: () => `${VENDOR}/qpdf.wasm` })) as QpdfInstance & {
    FS: { writeFile: (path: string, data: Uint8Array) => void };
  };
  instance.FS.writeFile("/in.pdf", new Uint8Array(await file.arrayBuffer()));
  const code = instance.callMain(args);
  return { code, read: () => instance.FS.readFile("/out.pdf") };
}

/** qpdf gives a wrong password and a damaged file the same exit code, so ask the PDF reader. */
async function isLocked(file: File, password = ""): Promise<boolean> {
  try {
    (await openPdfForPreview(file, password)).destroy();
    return false;
  } catch (err) {
    return err instanceof Error && err.name === "PasswordException";
  }
}

/** Encrypt with AES-256, so the file needs `password` to open. */
export async function lockPdf(file: File, password: string): Promise<Uint8Array> {
  const { code, read } = await qpdf(file, ["--encrypt", password, password, "256", "--", "/in.pdf", "/out.pdf"]);
  if (SUCCESS.includes(code)) return read();
  if (await isLocked(file)) throw new ApiError("This PDF already has a password. Use Unlock PDF first.");
  throw new ApiError("Could not protect this PDF. It may be damaged: try Repair PDF first.");
}

/** An empty password works for files that open freely but restrict printing or copying. */
export async function unlockPdf(file: File, password: string): Promise<Uint8Array> {
  const { code, read } = await qpdf(file, [`--password=${password}`, "--decrypt", "/in.pdf", "/out.pdf"]);
  if (SUCCESS.includes(code)) return read();
  if (await isLocked(file, password)) {
    throw new ApiError(password ? "That isn't the right password for this file." : "This PDF needs its password to open.");
  }
  throw new ApiError("Could not unlock this PDF. It may be damaged: try Repair PDF first.");
}
