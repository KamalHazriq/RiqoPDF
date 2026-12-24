import { ApiError } from "./api";

/** Parse a 1-based spec like "3,1,5-7" into 0-based indices, keeping order and repeats. */
export function parsePageSequence(spec: string, pageCount: number): number[] {
  const sequence: number[] = [];
  for (const rawPart of spec.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new ApiError(`"${part}" isn't a page number or range. Use a format like 1,3,5-7.`);
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    // Check the ends before expanding, so a huge range can't freeze the tab.
    for (const page of [start, end]) {
      if (page < 1 || page > pageCount) throw new ApiError(`Page ${page} is out of range (1-${pageCount})`);
    }
    const step = end >= start ? 1 : -1;
    for (let page = start; page !== end + step; page += step) sequence.push(page - 1);
  }
  return sequence;
}

/** Parse a 1-based spec like "1,3,5-7" into 0-based sorted unique indices. */
export function parsePageIndices(spec: string, pageCount: number): number[] {
  return [...new Set(parsePageSequence(spec, pageCount))].sort((a, b) => a - b);
}
