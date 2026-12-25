/** Where scripts/copy-assets.mjs puts the files that can't be bundled. */
export const VENDOR = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/vendor`;
