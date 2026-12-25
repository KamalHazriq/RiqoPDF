import { ApiError } from "./api";
import { detectLanguage } from "./detect-language";
import { runPrepared } from "./engine";
import { reportProgress } from "./progress";
import { readText, type Paragraph } from "./read-text";
import { onStop } from "./stoppable";
import { languageNamed } from "./translation-languages";
import type { TranslateReply, TranslateRequest } from "./translator.worker";

export const AUTO = "auto";
const SAMPLE = 5000; // Characters, plenty to tell the language by.

let stop: (() => void) | undefined;
onStop(() => stop?.());

const megabytes = (bytes: number) => Math.round(bytes / 1e6);

function translateTexts(request: TranslateRequest): Promise<string[]> {
  const worker = new Worker(new URL("./translator.worker.ts", import.meta.url), { type: "module" });
  return new Promise<string[]>((resolve, reject) => {
    const fail = (message: string) => reject(new ApiError(message));
    stop = () => fail("Stopped.");
    worker.onerror = () => fail("This device couldn't finish the translation. It may not have enough memory for it.");
    worker.onmessage = ({ data }: MessageEvent<TranslateReply>) => {
      if (data.status === "downloading") {
        reportProgress(`Downloading the language: ${megabytes(data.received)} of ${megabytes(data.total)} MB. Only the first time.`);
      } else if (data.status === "translated") {
        reportProgress(`Translating: ${Math.round((data.count / request.texts.length) * 100)}%`);
      } else if (data.status === "done") {
        resolve(data.texts);
      } else if (data.stage === "loading") {
        fail("Couldn't download the language. Check your connection and try again.");
      } else {
        fail("This device couldn't finish the translation. It may not have enough memory for it.");
      }
    };
    worker.postMessage(request);
  }).finally(() => {
    stop = undefined;
    worker.terminate(); // It holds hundreds of megabytes.
  });
}

/** The digits in a text, whatever script they're in and wherever they stand. */
function digits(text: string): string {
  return [...text.matchAll(/\p{Nd}/gu)]
    .map(([char]) => {
      const code = char.codePointAt(0)!;
      // Indian scripts start their digits at 6 in the last place of the code, others at 0.
      return code >= 0x966 && code < 0xd70 ? (code & 15) - 6 : code & 15;
    })
    .sort()
    .join("");
}

const withoutTags = (html: string) => html.replace(/<[^>]+>|&\w+;/g, " ");

/** Pages where a translated text doesn't have the numbers of the original. */
export function pagesToCheck(paragraphs: Paragraph[], translations: string[]): number[] {
  const pages = paragraphs.filter(({ html }, i) => translations[i] && digits(withoutTags(html)) !== digits(withoutTags(translations[i])));
  return [...new Set(pages.map(({ page }) => page))];
}

export async function translatePdf(file: File, from: string, to: string): Promise<Response> {
  const { source, paragraphs, sideways } = await readText(
    file,
    languageNamed(from)?.scan,
    "Some pages are scans. Choose the language they're in under “From”, then try again.",
  );
  let language = from;
  if (from === AUTO) {
    const sample = paragraphs.filter(({ html }) => html).map(({ text }) => text).join("\n").slice(0, SAMPLE); // prettier-ignore
    const detected = await detectLanguage(sample);
    if (!detected) throw new ApiError("Couldn't tell which language this is. Choose it under “From”, then try again.");
    language = detected;
  }
  const name = languageNamed(language)!.name;
  if (language === to) throw new ApiError(`This PDF is already in ${name}. Choose another language.`);

  // Headers, footers and labels often repeat.
  const unique = [...new Set(paragraphs.map(({ html }) => html).filter(Boolean))];
  reportProgress("Getting the translator ready…");
  const translated = new Map((await translateTexts({ texts: unique, from: language, to })).map((text, i) => [unique[i], text]));
  const translations = paragraphs.map(({ html }) => translated.get(html) ?? "");

  reportProgress("Putting the text back on the pages…");
  const response = await runPrepared("translate-pdf", source, { translations: JSON.stringify(translations), target: to });
  response.headers.set("x-translated-from", language);
  response.headers.set("x-check-pages", pagesToCheck(paragraphs, translations).join(","));
  response.headers.set("x-sideways-lines", String(sideways));
  return response;
}
