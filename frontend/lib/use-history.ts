"use client";

import { useCallback, useState } from "react";

interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Changes in a row with the same key count as one step, so typing a word is one undo. */
  key?: string;
}

export function useHistory<T>(initial: T) {
  const [history, setHistory] = useState<History<T>>({ past: [], present: initial, future: [] });

  const undo = useCallback(
    () =>
      setHistory((h) =>
        h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future] } : h,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setHistory((h) =>
        h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
      ),
    [],
  );

  return {
    undo,
    redo,
    value: history.present,
    set: (next: T | ((current: T) => T), key?: string) =>
      setHistory((h) => {
        const present = next instanceof Function ? next(h.present) : next;
        const past = key && key === h.key ? h.past : [...h.past, h.present];
        return { past, present, future: [], key };
      }),
    reset: (value: T) => setHistory({ past: [], present: value, future: [] }),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
