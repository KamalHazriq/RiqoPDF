import { ApiError } from "./api";
import type { EngineReply, EngineRequest } from "./engine.worker";
import { reportProgress } from "./progress";
import { onStop } from "./stoppable";

/** What the tools do is in backend/app/engine. This hands them the file and collects the result. */

type Answer<S extends EngineReply["status"]> = Extract<EngineReply, { status: S }>;
type Job = EngineRequest extends infer R ? (R extends EngineRequest ? Omit<R, "id"> : never) : never;

let worker: Worker | undefined;
let lastId = 0;
/** What to do when the job in the worker has to be given up. */
let giveUp: ((error: Error) => void) | undefined;

const NO_LOAD = "Couldn't load this tool. Check your connection and try again.";
const NO_ROOM = "This device couldn't finish that file. It may be too big for the memory your browser has.";

/** The device or the connection is the problem, so the server could still do it. */
function deviceError(message: string): ApiError {
  const error = new ApiError(message);
  error.serverCanHelp = true;
  return error;
}

function closeWorker() {
  worker?.terminate();
  worker = undefined;
}

onStop(() => {
  if (!giveUp) return;
  closeWorker();
  giveUp(deviceError("Stopped."));
});

function ask(job: Job, onLoaded?: () => void): Promise<EngineReply> {
  worker ??= new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
  const current = worker;
  const id = ++lastId;
  return new Promise<EngineReply>((resolve, reject) => {
    const listen = ({ data }: MessageEvent<EngineReply>) => {
      if (data.id !== id) return;
      if (data.status === "loaded" && job.step !== "warm-up") return onLoaded?.();
      finish();
      if (data.status === "refused") return reject(new ApiError(data.message));
      if (data.status !== "failed") return resolve(data);
      closeWorker(); // Python may be in pieces after this. Start afresh next time.
      reject(deviceError(data.stage === "loading" ? NO_LOAD : NO_ROOM));
    };
    const crash = () => {
      finish();
      closeWorker();
      reject(deviceError(NO_ROOM));
    };
    const finish = () => {
      current.removeEventListener("message", listen);
      current.removeEventListener("error", crash);
      if (job.step !== "warm-up") giveUp = undefined;
    };
    current.addEventListener("message", listen);
    current.addEventListener("error", crash);
    if (job.step !== "warm-up") {
      giveUp = (error) => {
        finish();
        reject(error);
      };
    }
    current.postMessage({ ...job, id });
  });
}

/** Download what this tool needs while the user is still choosing settings. */
export function warmUp(tool: string) {
  ask({ step: "warm-up", tool }).catch(() => {}); // The run itself reports it.
}

const loadingNote = () => reportProgress("Getting the tool ready. The first time takes longer…");
const loadedNote = () => reportProgress("");

/** Check the file, and read its scanned pages if this tool works with the text.
 *  Without a language to read them in, those are refused with `cantRead`. */
export async function prepare(tool: string, file: File, language: string | undefined, cantRead = ""): Promise<File> {
  loadingNote();
  const { scans } = (await ask({ step: "prepare", tool, file }, loadedNote)) as Answer<"prepared">;
  if (!scans.length) return file;
  if (!language) throw new ApiError(cantRead);
  const { addTextLayer } = await import("./ocr");
  return new File([(await addTextLayer(file, scans, [language], false)).bytes], file.name);
}

/** Run a tool on a file that `prepare` returned. */
export async function runPrepared(tool: string, file: File, options: Record<string, string>): Promise<Response> {
  const done = (await ask({ step: "run", tool, file, options }, loadedNote)) as Answer<"done">;
  return new Response(new Blob([done.bytes], { type: done.type }), {
    headers: { ...done.facts, "content-type": done.type, "content-disposition": `attachment; filename="${done.name}"` },
  });
}

export async function runOnDevice(tool: string, file: File, options: Record<string, string>): Promise<Response> {
  return runPrepared(tool, await prepare(tool, file, options.language || "eng"), options);
}
