import { ApiError } from "./api";
import { detectLanguage } from "./detect-language";
import { reportProgress } from "./progress";
import { readText, type Paragraph } from "./read-text";

export type SummaryLength = "short" | "medium" | "long";
export type Method = "sentences" | "ai";

interface Sentence {
  text: string;
  page: number;
  words: Map<string, number>;
  /** Where in the document it starts, from 0 to 1. */
  place: number;
  opens: boolean;
  paragraph: number;
}

const SENTENCES: Record<SummaryLength, number> = { short: 3, medium: 7, long: 15 };
const MIN_WORDS = 6;
const MAX_WORDS = 60;

/** Paragraphs of running text: no headings, table cells, or headers and footers. */
export function runningText(paragraphs: Paragraph[]): Paragraph[] {
  const pages = new Map<string, Set<number>>();
  // "Page 3 of 9" is the same line on every page.
  const key = (text: string) => text.replace(/\p{Nd}+/gu, "#");
  for (const { text, page } of paragraphs) pages.set(key(text), (pages.get(key(text)) ?? new Set()).add(page));
  return paragraphs.filter(({ text }) => pages.get(key(text))!.size < 3 && wordsIn(text).length >= MIN_WORDS);
}

function wordsIn(text: string, language?: string): string[] {
  return [...new Intl.Segmenter(language, { granularity: "word" }).segment(text)].filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment.toLowerCase());
}

function sentencesIn(paragraphs: Paragraph[], language?: string): Sentence[] {
  const segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
  return paragraphs.flatMap(({ text, page }, i) =>
    [...segmenter.segment(text)].map(({ segment }, j) => {
      const words = new Map<string, number>();
      for (const word of wordsIn(segment, language)) words.set(word, (words.get(word) ?? 0) + 1);
      return { text: segment.trim(), page, words, place: i / paragraphs.length, opens: j === 0, paragraph: i };
    }),
  );
}

type Vector = Map<string, number>;

function likeness(a: Vector, b: Vector): number {
  let [dot, sizeA, sizeB] = [0, 0, 0];
  for (const [word, weight] of a) {
    dot += weight * (b.get(word) ?? 0);
    sizeA += weight ** 2;
  }
  for (const weight of b.values()) sizeB += weight ** 2;
  return dot / Math.sqrt(sizeA * sizeB) || 0;
}

/**
 * The sentences that say most of what the document is about, in their original
 * order. Each is compared with the document as a whole, and with the ones
 * already picked so they don't repeat each other.
 */
export function keySentences(paragraphs: Paragraph[], count: number, language?: string): Sentence[] {
  const all = sentencesIn(runningText(paragraphs), language);
  const spread = new Map<string, number>();
  for (const { words } of all) for (const word of words.keys()) spread.set(word, (spread.get(word) ?? 0) + 1);
  // Words in most sentences, such as "the", say nothing. Neither do words used once.
  const weigh = (words: Vector): Vector =>
    new Map([...words].map(([word, times]) => [word, spread.get(word)! < 2 && all.length > 20 ? 0 : times * Math.log(all.length / spread.get(word)! + 0.01)]));
  const whole: Vector = new Map();
  for (const { words } of all) for (const [word, weight] of weigh(words)) whole.set(word, (whole.get(word) ?? 0) + weight);

  const candidates = all
    .filter(({ words }) => words.size >= MIN_WORDS && words.size <= MAX_WORDS)
    .map((sentence) => {
      const vector = weigh(sentence.words);
      // Writers put the point first: in the document, and in the paragraph.
      const bonus = (sentence.place < 0.1 ? 1.25 : 1) * (sentence.opens ? 1.15 : 1);
      return { sentence, vector, score: likeness(vector, whole) * bonus };
    });
  const picked: typeof candidates = [];
  while (picked.length < count && candidates.length) {
    const worth = candidates.map(({ sentence, vector, score }) => {
      const repeats = Math.max(0, ...picked.map((other) => likeness(vector, other.vector)));
      const isCovered = picked.some((other) => other.sentence.paragraph === sentence.paragraph);
      return score * (1 - 0.6 * repeats) * (isCovered ? 0.6 : 1);
    });
    picked.push(...candidates.splice(worth.indexOf(Math.max(...worth)), 1));
  }
  const chosen = new Set(picked.map(({ sentence }) => sentence));
  return all.filter((sentence) => chosen.has(sentence));
}

/** Chrome and Edge can have a language model of their own. The page calls it, but it runs on the device. */
interface Summarizer {
  inputQuota: number;
  measureInputUsage(text: string): Promise<number>;
  summarize(text: string): Promise<string>;
  destroy(): void;
}

interface SummarizerApi {
  availability(options?: object): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  create(options: object): Promise<Summarizer>;
}

const AI_LANGUAGES = ["en", "ja", "es", "de", "fr"];
const api = () => (globalThis as unknown as { Summarizer?: SummarizerApi }).Summarizer;

/** Whether this browser can write a summary itself, and whether it has to download its model first. */
export async function browserAi(): Promise<"ready" | "download" | null> {
  const state = await api()?.availability().catch(() => undefined);
  if (!state || state === "unavailable") return null;
  return state === "available" ? "ready" : "download";
}

/** Has to be called right after a click: browsers insist on that before they download a model. */
function startAi(length: SummaryLength): Promise<Summarizer> {
  return api()!.create({
    type: "key-points",
    format: "plain-text",
    length,
    expectedInputLanguages: AI_LANGUAGES,
    monitor: (progress: EventTarget) =>
      progress.addEventListener("downloadprogress", (event) =>
        reportProgress(`Your browser is downloading its AI model: ${Math.round((event as ProgressEvent).loaded * 100)}%. Only the first time.`),
      ),
  });
}

/** Texts as long as the model can take in one go. */
async function parts(ai: Summarizer, paragraphs: string[]): Promise<string[]> {
  const text = paragraphs.join("\n");
  if ((await ai.measureInputUsage(text)) <= ai.inputQuota * 0.9 || paragraphs.length < 2) return [text];
  const middle = Math.ceil(paragraphs.length / 2);
  return [...(await parts(ai, paragraphs.slice(0, middle))), ...(await parts(ai, paragraphs.slice(middle)))];
}

async function writeSummary(ai: Summarizer, paragraphs: string[]): Promise<string> {
  const texts = await parts(ai, paragraphs);
  const summaries: string[] = [];
  for (const [i, text] of texts.entries()) {
    reportProgress(texts.length > 1 ? `Summarizing part ${i + 1} of ${texts.length}…` : "Summarizing…");
    summaries.push(await ai.summarize(text));
  }
  if (summaries.length === 1) return summaries[0];
  // Long documents: a summary of the summaries, as long as that makes it shorter.
  return summaries.length < paragraphs.length ? writeSummary(ai, summaries) : summaries.join("\n");
}

export async function summarizePdf(file: File, method: Method, length: SummaryLength, scanLanguage: string): Promise<Response> {
  const starting = method === "ai" ? startAi(length) : undefined;
  starting?.catch(() => {}); // Looked at below, once the text is there.
  const { paragraphs } = await readText(file, scanLanguage);
  const text = runningText(paragraphs);
  if (!text.length) throw new ApiError("There isn't enough running text in this PDF to summarize.");
  let summary: string;
  if (starting) {
    let ai: Summarizer | undefined;
    try {
      ai = await starting;
      summary = await writeSummary(ai, text.map((paragraph) => paragraph.text)); // prettier-ignore
    } catch {
      throw new ApiError("Your browser's AI couldn't summarize this. Choose “Key sentences” instead.");
    } finally {
      ai?.destroy();
    }
  } else {
    const language = await detectLanguage(text.map((paragraph) => paragraph.text).join("\n").slice(0, 5000)); // prettier-ignore
    const pages = new Set(paragraphs.map(({ page }) => page)).size;
    summary = keySentences(paragraphs, SENTENCES[length], language)
      .map((sentence) => `• ${sentence.text}${pages > 1 ? ` (page ${sentence.page})` : ""}`)
      .join("\n\n");
  }
  return new Response(new Blob([summary.trim() + "\n"], { type: "text/plain" }), {
    headers: { "content-type": "text/plain", "content-disposition": 'attachment; filename="summary.txt"', "x-method": method },
  });
}
