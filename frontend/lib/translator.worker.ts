/**
 * Translates on the device with Bergamot, the engine behind Firefox's own
 * translation, and Mozilla's models. They come from this site, where
 * scripts/get-translation-models.mjs puts them. The text never goes anywhere.
 */
import list from "../scripts/translation-models.json";
import { VENDOR } from "./vendor";

export interface TranslateRequest {
  /** Pieces of simple HTML. */
  texts: string[];
  from: string;
  to: string;
}

export type TranslateReply =
  | { status: "downloading"; received: number; total: number }
  | { status: "translated"; count: number }
  | { status: "done"; texts: string[] }
  | { status: "failed"; stage: "loading" | "working" };

type FileType = "model" | "lex" | "vocab" | "srcvocab" | "trgvocab";

interface ModelFile {
  path: string;
  sha256: string;
  size: number;
}

interface Memory {
  getByteArrayView(): Uint8Array;
}

/** The parts of the engine we use. It doesn't come with types. */
interface Bergamot {
  AlignedMemory: new (size: number, alignment: number) => Memory;
  AlignedMemoryList: new () => { push_back(memory: Memory): void };
  VectorString: new () => { push_back(text: string): void; delete(): void };
  VectorResponseOptions: new () => { push_back(options: object): void; delete(): void };
  BlockingService: new (options: object) => {
    translate(model: object, texts: object, options: object): Responses;
    translateViaPivoting(first: object, second: object, texts: object, options: object): Responses;
  };
  TranslationModel: new (from: string, to: string, config: string, model: Memory, lex: Memory, vocabs: object, quality: null) => object;
}

interface Responses {
  size(): number;
  get(index: number): { getTranslatedText(): string };
  delete(): void;
}

const HOME = `${VENDOR}/translator-0.6.0`;
const ALIGNMENT: Record<FileType, number> = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
/** How much to translate at a time, in characters. Progress is reported in between. */
const BATCH = 1500;

/** The settings Firefox uses. */
const CONFIG = Object.entries({
  "beam-size": 1,
  normalize: "1.0",
  "word-penalty": 0,
  "max-length-break": 128,
  "mini-batch-words": 1024,
  workspace: 128,
  "max-length-factor": "2.0",
  "skip-cost": true,
  "cpu-threads": 0,
  quiet: true,
  "quiet-translation": true,
  "gemm-precision": "int8shiftAlphaAll",
  alignment: "soft",
})
  .map(([key, value]) => `${key}: ${value}\n`)
  .join("");

const reply = (message: TranslateReply) => self.postMessage(message);

async function download(url: string, onReceived: (bytes: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  const counted = response.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        onReceived(chunk.length);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(counted.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function startEngine(): Promise<Bergamot> {
  const [{ default: load }, wasmBinary] = await Promise.all([
    import(/* webpackIgnore: true */ `${HOME}/bergamot-translator.mjs`),
    fetch(`${HOME}/bergamot-translator.wasm`).then((response) => {
      if (!response.ok) throw new Error(`Translator: ${response.status}`);
      return response.arrayBuffer();
    }),
  ]);
  return new Promise((resolve, reject) => {
    // Errors on its way up aren't passed on in any other way.
    self.addEventListener("unhandledrejection", ({ reason }) => reject(reason));
    const engine = load({
      INITIAL_MEMORY: 41_943_040,
      print: () => {},
      onAbort: () => reject(new Error("The translator stopped")),
      onRuntimeInitialized: () => queueMicrotask(() => resolve(engine)), // `engine` isn't set yet at this point.
      wasmBinary,
    });
  });
}

function buildModel(engine: Bergamot, from: string, to: string, files: Map<FileType, ArrayBuffer>): object {
  const memory = (type: FileType) => {
    const data = files.get(type)!;
    const aligned = new engine.AlignedMemory(data.byteLength, ALIGNMENT[type]);
    aligned.getByteArrayView().set(new Uint8Array(data));
    return aligned;
  };
  const vocabs = new engine.AlignedMemoryList();
  for (const type of files.has("vocab") ? (["vocab"] as const) : (["srcvocab", "trgvocab"] as const)) vocabs.push_back(memory(type));
  return new engine.TranslationModel(from, to, CONFIG, memory("model"), memory("lex"), vocabs, null);
}

async function loadModels(from: string, to: string): Promise<{ engine: Bergamot; models: object[] }> {
  // Every model translates to or from English.
  const steps = from === "en" || to === "en" ? [[from, to]] : [[from, "en"], ["en", to]]; // prettier-ignore
  const starting = startEngine();
  const picked = steps.map((step) => Object.entries((list.models as Record<string, Partial<Record<FileType, ModelFile>>>)[step.join("-")]));
  const total = picked.flat().reduce((sum, [, { size }]) => sum + size, 0);
  let received = 0;
  const onReceived = (bytes: number) => reply({ status: "downloading", received: (received += bytes), total });
  const files = await Promise.all(
    picked.map(async (model, i) => {
      const home = `${VENDOR}/translation/${steps[i].join("-")}`;
      const load = async ([type, { sha256 }]: [string, ModelFile]) =>
        [type as FileType, await download(`${home}/${type}-${sha256.slice(0, 12)}.gz`, onReceived)] as const;
      return new Map(await Promise.all(model.map(load)));
    }),
  );
  const engine = await starting;
  return { engine, models: steps.map(([source, target], i) => buildModel(engine, source, target, files[i])) };
}

function translate(engine: Bergamot, models: object[], texts: string[]): string[] {
  const service = new engine.BlockingService({ cacheSize: 0 });
  const translated: string[] = [];
  for (let start = 0; start < texts.length; ) {
    const messages = new engine.VectorString();
    const options = new engine.VectorResponseOptions();
    let end = start;
    for (let size = 0; end < texts.length && (end === start || size + texts[end].length <= BATCH); end++) {
      size += texts[end].length;
      messages.push_back(texts[end]);
      options.push_back({ qualityScores: false, alignment: true, html: true });
    }
    const responses =
      models.length === 1
        ? service.translate(models[0], messages, options)
        : service.translateViaPivoting(models[0], models[1], messages, options);
    for (let i = 0; i < responses.size(); i++) translated.push(responses.get(i).getTranslatedText());
    for (const used of [responses, messages, options]) used.delete();
    start = end;
    reply({ status: "translated", count: end });
  }
  return translated;
}

self.onmessage = async ({ data }: MessageEvent<TranslateRequest>) => {
  let loaded: Awaited<ReturnType<typeof loadModels>>;
  try {
    loaded = await loadModels(data.from, data.to);
  } catch (error) {
    console.warn(error);
    return reply({ status: "failed", stage: "loading" });
  }
  try {
    reply({ status: "done", texts: translate(loaded.engine, loaded.models, data.texts) });
  } catch (error) {
    console.warn(error);
    reply({ status: "failed", stage: "working" });
  }
};
