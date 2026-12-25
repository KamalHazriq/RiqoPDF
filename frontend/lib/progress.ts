import { useSyncExternalStore } from "react";

/** What a long job is doing right now, such as "Reading page 3 of 20". */
let current = "";
const listeners = new Set<() => void>();

export function reportProgress(message: string) {
  current = message;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useProgress(): string {
  return useSyncExternalStore(subscribe, () => current, () => "");
}
