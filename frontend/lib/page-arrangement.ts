/** One page of the file being built: which original page, turned how far. */
export interface ArrangedPage {
  id: number;
  /** 0-based page in the original PDF. */
  source: number;
  /** Extra clockwise turn: 0, 90, 180 or 270. */
  turn: number;
}

export function originalArrangement(pageCount: number): ArrangedPage[] {
  return Array.from({ length: pageCount }, (_, i) => ({ id: i, source: i, turn: 0 }));
}

export function isUnchanged(pages: ArrangedPage[], pageCount: number): boolean {
  return pages.length === pageCount && pages.every((page, i) => page.source === i && page.turn === 0);
}

export function movePage(pages: ArrangedPage[], from: number, to: number): ArrangedPage[] {
  if (from === to || to < 0 || to >= pages.length) return pages;
  const next = [...pages];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function turnPageAt(pages: ArrangedPage[], index: number): ArrangedPage[] {
  return pages.map((page, i) => (i === index ? { ...page, turn: (page.turn + 90) % 360 } : page));
}

export function duplicatePageAt(pages: ArrangedPage[], index: number): ArrangedPage[] {
  const id = Math.max(...pages.map((page) => page.id)) + 1;
  return [...pages.slice(0, index + 1), { ...pages[index], id }, ...pages.slice(index + 1)];
}

export function removeSources(pages: ArrangedPage[], sources: number[]): ArrangedPage[] {
  const removed = new Set(sources);
  return pages.filter((page) => !removed.has(page.source));
}

/** The `order` and `rotations` values the organize-pdf tool takes. */
export function toOrganizeFields(pages: ArrangedPage[]): { order: string; rotations: string } {
  return {
    order: pages.map((page) => page.source + 1).join(","),
    rotations: pages.map((page) => page.turn).join(","),
  };
}
