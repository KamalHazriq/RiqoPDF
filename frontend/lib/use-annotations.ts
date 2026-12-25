"use client";

import { useEffect, useState } from "react";
import type { ViewBox } from "./page-geometry";
import { newAnnotationId, type Annotation } from "./pdf-editor-types";
import { useHistory } from "./use-history";

/** Without its id, each kind of annotation on its own (plain Omit would merge them). */
type NewAnnotation<T = Annotation> = T extends Annotation ? Omit<T, "id"> : never;

/** What's placed on a document's pages, which of it is selected, and undo. */
export function useAnnotations() {
  const history = useHistory<Annotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { value: items, set, undo, redo } = history;

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey)) return;
      // Text boxes have their own undo.
      if ((e.target as Element).closest?.("input:not([type=radio], [type=checkbox], [type=range]), textarea")) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [undo, redo]);

  function add(annotation: NewAnnotation): string {
    const id = newAnnotationId();
    set((current) => [...current, { ...annotation, id } as Annotation]);
    setSelectedId(id);
    return id;
  }

  return {
    ...history,
    items,
    selectedId,
    selected: items.find((item) => item.id === selectedId) ?? null,
    select: setSelectedId,
    editingId,
    edit: setEditingId,
    add,
    change(id: string, patch: Partial<Annotation>, key?: string) {
      set((current) => current.map((item) => (item.id === id ? ({ ...item, ...patch } as Annotation) : item)), key);
    },
    remove(id: string) {
      set((current) => current.filter((item) => item.id !== id));
      setSelectedId((current) => (current === id ? null : current));
    },
    /** The same thing in the same place on all other pages. */
    copyToEveryPage(id: string, pageCount: number) {
      set((current) => {
        const original = current.find((item) => item.id === id);
        if (!original) return current;
        const others = Array.from({ length: pageCount }, (_, page) => page).filter((page) => page !== original.page);
        return [...current, ...others.map((page) => ({ ...original, id: newAnnotationId(), page }))];
      });
    },
  };
}

/** A box of a given shape in the middle of the page. `aspect` is height over width, in points. */
export function middleOfPage(widthPct: number, aspect: number, page: { width: number; height: number }): ViewBox {
  let [wPct, hPct] = [widthPct, (widthPct * page.width * aspect) / page.height];
  if (hPct > 60) [wPct, hPct] = [(wPct * 60) / hPct, 60];
  return { xPct: (100 - wPct) / 2, yPct: (100 - hPct) / 2, wPct, hPct };
}
