/**
 * Runs backend/app/engine, the same Python the server uses, in the browser.
 * It lives in a worker so the page stays responsive during a long job.
 */
import type { PyodideInterface } from "pyodide";
import { VENDOR } from "./vendor";

/** Written by scripts/copy-assets.mjs. */
interface PackageList {
  core: string;
  engine: string;
  always: string[];
  tools: Record<string, string[]>;
}

export type EngineRequest = { id: number; tool: string } & (
  | { step: "warm-up" }
  | { step: "prepare"; file: File }
  | { step: "run"; file: File; options: Record<string, string> }
);

export type EngineReply = { id: number } & (
  | { status: "loaded" }
  | { status: "prepared"; scans: number[] }
  | { status: "done"; bytes: Uint8Array<ArrayBuffer>; name: string; type: string; facts: Record<string, string> }
  /** Something about the file or the settings. The message says what. */
  | { status: "refused"; message: string }
  /** This device or connection couldn't do it. The server might. */
  | { status: "failed"; stage: "loading" | "working" }
);

const HOME = `${VENDOR}/python`;

const START = `
import sys, types
from pathlib import Path

# pdf2docx only uses this for its command line.
sys.modules["fire"] = types.ModuleType("fire")
sys.modules["fire"].Fire = None
sys.path.insert(0, "/engine")
import logging; logging.disable(logging.WARNING)
from engine import TOOLS, ToolError, prepare, run

SOURCE = Path("/in/file.pdf")

def _answer(work):
    try:
        return {"status": "ok", **work()}
    except ToolError as error:
        return {"status": "refused", "message": error.message}
    finally:
        for leftover in Path("/out").iterdir():
            if leftover != FINISHED:
                leftover.unlink()

FINISHED = Path("/out/finished")

def _run(tool, options):
    out = Path("/out") / TOOLS[tool].output
    facts = run(tool, SOURCE, out, options)
    out.rename(FINISHED)
    return {"facts": facts, "name": out.name, "type": TOOLS[tool].media_type}

def do(step, tool, options):
    if step == "prepare":
        return _answer(lambda: {"scans": prepare(tool, SOURCE)})
    return _answer(lambda: _run(tool, options))
`;

let starting: Promise<{ py: PyodideInterface; list: PackageList }> | undefined;
const loaded = new Set<string>();

async function get(name: string): Promise<Response> {
  const response = await fetch(`${HOME}/${name}`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response;
}

async function start() {
  const list: PackageList = await (await get("files.json")).json();
  const { loadPyodide } = await import(/* webpackIgnore: true */ `${HOME}/${list.core}/pyodide.mjs`);
  const py: PyodideInterface = await loadPyodide({ indexURL: `${HOME}/${list.core}/` });
  await load(py, list.always);
  py.unpackArchive(await (await get(list.engine)).arrayBuffer(), "zip", { extractDir: "/engine" });
  py.FS.mkdirTree("/in");
  py.FS.mkdirTree("/out");
  py.runPython(START);
  return { py, list };
}

async function load(py: PyodideInterface, names: string[]) {
  const missing = names.filter((name) => !loaded.has(name));
  if (!missing.length) return;
  const origin = self.location.origin;
  // It doesn't throw when a download fails.
  const arrived = await py.loadPackage(missing.map((name) => `${origin}${HOME}/${name}`), {
    messageCallback: () => {},
    errorCallback: () => {},
  });
  if (arrived.length < missing.length) throw new Error("A package didn't load");
  for (const name of missing) loaded.add(name);
}

async function work(py: PyodideInterface, request: Exclude<EngineRequest, { step: "warm-up" }>): Promise<EngineReply> {
  const { id, step, tool, file } = request;
  // All at once: Python reads in small steps, and each one is slow on a File.
  py.FS.writeFile("/in/file.pdf", new Uint8Array(await file.arrayBuffer()), { canOwn: true });
  const options = py.toPy(step === "run" ? request.options : {});
  try {
    const answer = py.globals.get("do")(step, tool, options);
    const result = answer.toJs({ dict_converter: Object.fromEntries });
    answer.destroy();
    if (result.status === "refused") return { id, status: "refused", message: result.message };
    if (step === "prepare") return { id, status: "prepared", scans: result.scans };
    const bytes = py.FS.readFile("/out/finished") as Uint8Array<ArrayBuffer>;
    py.FS.unlink("/out/finished");
    return { id, status: "done", bytes, name: result.name, type: result.type, facts: result.facts };
  } finally {
    options.destroy();
    py.FS.unlink("/in/file.pdf");
  }
}

const reply = (message: EngineReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

async function handle(request: EngineRequest) {
  const { id, tool } = request;
  let py: PyodideInterface;
  try {
    starting ??= start();
    const engine = await starting;
    py = engine.py;
    await load(py, engine.list.tools[tool] ?? []);
  } catch (error) {
    console.warn(error);
    starting = undefined;
    loaded.clear();
    return reply({ id, status: "failed", stage: "loading" });
  }
  if (request.step === "warm-up") return reply({ id, status: "loaded" });
  reply({ id, status: "loaded" });
  try {
    const answer = await work(py, request);
    reply(answer, answer.status === "done" ? [answer.bytes.buffer] : []);
  } catch (error) {
    console.warn(error);
    reply({ id, status: "failed", stage: "working" });
  }
}

let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<EngineRequest>) => {
  queue = queue.then(() => handle(data));
};
