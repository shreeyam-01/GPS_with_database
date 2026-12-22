/** Treat spacing, punctuation and optional Devanagari joiners alike in both search views. */
export const normalizeQuery = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFC")
    .replace(/[\s._-]|\u200c|\u200d/g, "");
