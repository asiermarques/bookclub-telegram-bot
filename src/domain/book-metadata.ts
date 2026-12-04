/** Book details read from a link or typed by a Member. Always untrusted: normalize before storing. */
export interface BookMetadata {
  title: string | null;
  author: string | null;
  coverUrl: string | null;
  isbn: string | null;
}

export type RawBookMetadata = Partial<Record<keyof BookMetadata, string | null>>;

export const MAX_TITLE_LENGTH = 256;
export const MAX_AUTHOR_LENGTH = 200;
export const MAX_COVER_URL_LENGTH = 2048;

function cleanText(raw: string | null | undefined, maxLength: number): string | null {
  if (raw == null) return null;
  // Drop control characters, then collapse whitespace.
  const text = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (text === "") return null;
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

function cleanCoverUrl(raw: string | null | undefined): string | null {
  if (raw == null || raw.length > MAX_COVER_URL_LENGTH) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function isbn13CheckDigit(first12: string): number {
  const sum = [...first12].reduce((acc, digit, i) => acc + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

/** Validates an ISBN-10 or ISBN-13 and returns it as ISBN-13 digits, so both forms dedupe together. */
export function normalizeIsbn(raw: string): string | null {
  const compact = raw.replace(/^\s*ISBN(-1[03])?:?/i, "").replace(/[\s-]/g, "").toUpperCase();

  if (/^97[89]\d{10}$/.test(compact)) {
    return isbn13CheckDigit(compact.slice(0, 12)) === Number(compact[12]) ? compact : null;
  }
  if (/^\d{9}[\dX]$/.test(compact)) {
    const sum = [...compact].reduce((acc, char, i) => acc + (char === "X" ? 10 : Number(char)) * (10 - i), 0);
    if (sum % 11 !== 0) return null;
    const first12 = `978${compact.slice(0, 9)}`;
    return `${first12}${isbn13CheckDigit(first12)}`;
  }
  return null;
}

export function normalizeBookMetadata(raw: RawBookMetadata): BookMetadata {
  return {
    title: cleanText(raw.title, MAX_TITLE_LENGTH),
    author: cleanText(raw.author, MAX_AUTHOR_LENGTH),
    coverUrl: cleanCoverUrl(raw.coverUrl),
    isbn: raw.isbn == null ? null : normalizeIsbn(raw.isbn),
  };
}

/**
 * Parses a Member's "Title — Author" reply (US-005). The author is optional. Em and en dashes
 * always separate; a hyphen only when surrounded by spaces, so "Spider-Man" stays whole.
 */
const TITLE_AUTHOR_SEPARATOR = /\s*[—–]\s*|\s+-\s+/;

export function parseTitleAndAuthor(text: string): { title: string; author: string | null } | null {
  const separator = TITLE_AUTHOR_SEPARATOR.exec(text);
  const titlePart = separator ? text.slice(0, separator.index) : text;
  const authorPart = separator ? text.slice(separator.index + separator[0].length) : null;
  const title = cleanText(titlePart, MAX_TITLE_LENGTH);
  return title === null ? null : { title, author: cleanText(authorPart, MAX_AUTHOR_LENGTH) };
}
