/** Jobs that can be stopped halfway. Each part that does long work says how. */
const stops = new Set<() => void>();

export function onStop(stop: () => void) {
  stops.add(stop);
}

export function stopAll() {
  for (const stop of stops) stop();
}
