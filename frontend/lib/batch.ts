import JSZip from "jszip";
import { ApiError, filenameFromDisposition } from "./api";
import { outputFilename } from "./filenames";

export interface Result {
  source: File;
  blob: Blob;
  filename: string;
  response: Response;
  finishedAt: Date;
}

export interface Failure {
  source: File;
  message: string;
  serverCanHelp: boolean;
}

/** The server allows a number of runs per minute. Wait that out, once, rather than fail. */
const MAX_WAIT_SECONDS = 60;

function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

async function runOnce(run: (file: File) => Promise<Response>, file: File, fallback: string): Promise<Result> {
  const response = await run(file);
  const blob = await response.blob();
  const filename = outputFilename(file.name, filenameFromDisposition(response, fallback));
  return { source: file, blob, filename, response, finishedAt: new Date() };
}

/** Run a tool on each file in turn. One bad file doesn't stop the others. */
export async function runEach(
  files: File[],
  run: (file: File) => Promise<Response>,
  fallback: string,
  onProgress: (done: number) => void,
): Promise<{ results: Result[]; failures: Failure[] }> {
  const results: Result[] = [];
  const failures: Failure[] = [];
  for (const [i, file] of files.entries()) {
    onProgress(i);
    try {
      results.push(await runOnce(run, file, fallback));
    } catch (err) {
      const wait = err instanceof ApiError ? err.retryAfterSeconds : undefined;
      if (files.length > 1 && wait && wait <= MAX_WAIT_SECONDS) {
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        try {
          results.push(await runOnce(run, file, fallback));
          continue;
        } catch (secondErr) {
          err = secondErr;
        }
      }
      failures.push({ source: file, message: messageOf(err), serverCanHelp: err instanceof ApiError && err.serverCanHelp });
    }
  }
  return { results, failures };
}

/** Names for files going into one folder: repeats get a number, "a.pdf", "a (2).pdf". */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let unique = name;
    for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${base} (${n})${extension}`;
    used.add(unique.toLowerCase());
    return unique;
  });
}

export async function zipResults(results: Result[]): Promise<Blob> {
  const zip = new JSZip();
  const names = uniqueNames(results.map((result) => result.filename));
  results.forEach((result, i) => zip.file(names[i], result.blob));
  return zip.generateAsync({ type: "blob" });
}
