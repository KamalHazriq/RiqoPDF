/** Finished files on their way to another tool. Kept in memory only, so a reload forgets them. */
let waiting: File[] = [];

export function handOff(files: File[]) {
  waiting = files;
}

/** The files, once. Whichever tool opens next gets them, so they can't turn up later by surprise. */
export function takeHandedOff(): File[] {
  const files = waiting;
  waiting = [];
  return files;
}
