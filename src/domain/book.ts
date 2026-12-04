import type { ClubId, MemberId } from "./club.ts";

export type BookId = string;
export type MetadataStatus = "pending" | "extracted" | "manual" | "failed";

export interface Book {
  clubId: ClubId;
  id: BookId;
  canonicalUrl: string;
  title: string | null;
  author: string | null;
  coverUrl: string | null;
  isbn: string | null;
  metadataStatus: MetadataStatus;
  addedBy: MemberId;
  addedAt: Date;
}

/** Query parameters that only track where a click came from; they never identify a Book. */
const TRACKING_PARAMS = new Set(["ref", "fbclid", "gclid", "yclid", "igshid", "mc_cid", "mc_eid", "_hsenc", "_hsmi"]);

function isTrackingParam(name: string): boolean {
  const key = name.toLowerCase();
  return key.startsWith("utm_") || TRACKING_PARAMS.has(key);
}

/**
 * Validates a member-supplied link and returns its canonical form (ADR 0003): `https` only,
 * no credentials, lowercase host, default port, fragment and tracking parameters removed,
 * no trailing slash. Returns null when the input is not an acceptable Book link.
 */
export function canonicalizeBookLink(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.hostname === "") return null;

  url.hash = "";
  for (const name of [...url.searchParams.keys()]) {
    if (isTrackingParam(name)) url.searchParams.delete(name);
  }
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  const canonical = url.toString();
  // URL keeps a bare "?" once every parameter is removed; drop it.
  return canonical.endsWith("?") ? canonical.slice(0, -1) : canonical;
}

/** The short label shown for a Book without a title (BR-003): domain + path. */
export function bookLinkLabel(canonicalUrl: string): string {
  const url = new URL(canonicalUrl);
  const host = url.hostname.replace(/^www\./, "");
  return url.pathname === "/" ? host : `${host}${url.pathname}`;
}

/** How a Book is named to Members: title (plus author), or its link label until it has a title. */
export function bookLabel(book: Pick<Book, "title" | "author" | "canonicalUrl">): string {
  if (book.title === null) return bookLinkLabel(book.canonicalUrl);
  return book.author === null ? book.title : `${book.title} — ${book.author}`;
}
