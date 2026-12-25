import type { PDFDocumentProxy } from "pdfjs-dist";

export interface FoundData {
  kind: string;
  text: string;
}

/** The last digit of a payment card number checks the others. */
function isCardNumber(text: string): boolean {
  const digits = text.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19 || /^0+$/.test(digits)) return false;
  let sum = 0;
  [...digits].reverse().forEach((digit, i) => {
    const doubled = Number(digit) * (i % 2 ? 2 : 1);
    sum += doubled > 9 ? doubled - 9 : doubled;
  });
  return sum % 10 === 0;
}

/** A Malaysian IC starts with a birth date. */
function isMalaysianIc(text: string): boolean {
  const [month, day] = [Number(text.slice(2, 4)), Number(text.slice(4, 6))];
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** Ordered: a match by an earlier rule isn't offered again by a later one. */
const RULES: { kind: string; pattern: RegExp; check?: (text: string) => boolean }[] = [
  { kind: "Email", pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { kind: "Card number", pattern: /\b\d(?:[ -]?\d){12,18}\b/g, check: isCardNumber },
  { kind: "IC number", pattern: /\b\d{6}-\d{2}-\d{4}\b/g, check: isMalaysianIc },
  { kind: "US Social Security number", pattern: /\b(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  { kind: "Bank account (IBAN)", pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g },
  { kind: "Phone", pattern: /(?:\+\d{1,3}[ -]?)?(?:\(\d{1,4}\)[ -]?)?\d{2,4}[ -]\d{3,4}(?:[ -]?\d{3,4})\b|\+\d{8,15}\b/g, check: (text) => text.replace(/\D/g, "").length >= 8 },
];

export function findPersonalData(text: string): FoundData[] {
  const found = new Map<string, FoundData>();
  let rest = text;
  for (const { kind, pattern, check } of RULES) {
    rest = rest.replace(pattern, (match) => {
      if (check && !check(match)) return match;
      found.set(match, { kind, text: match });
      return "\n";
    });
  }
  return [...found.values()];
}

/** Look through a whole document, in the browser. */
export async function scanForPersonalData(doc: PDFDocumentProxy): Promise<{ found: FoundData[]; hasText: boolean }> {
  let text = "";
  for (let number = 1; number <= doc.numPages; number++) {
    const { items } = await (await doc.getPage(number)).getTextContent();
    for (const item of items) if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
    text += "\n";
  }
  return { found: findPersonalData(text), hasText: /\S/.test(text) };
}
