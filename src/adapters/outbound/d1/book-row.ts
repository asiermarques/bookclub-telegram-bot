import type { Book, MetadataStatus } from "../../../domain/book.ts";
import { toClubId, toMemberId } from "../../../domain/club.ts";

export interface BookRow {
  chat_id: number;
  id: string;
  canonical_url: string;
  isbn: string | null;
  title: string | null;
  author: string | null;
  cover_url: string | null;
  metadata_status: MetadataStatus;
  added_by: number;
  added_at: string;
}

export const BOOK_COLUMNS =
  "chat_id, id, canonical_url, isbn, title, author, cover_url, metadata_status, added_by, added_at";

export function toBook(row: BookRow): Book {
  return {
    clubId: toClubId(row.chat_id),
    id: row.id,
    canonicalUrl: row.canonical_url,
    title: row.title,
    author: row.author,
    coverUrl: row.cover_url,
    isbn: row.isbn,
    metadataStatus: row.metadata_status,
    addedBy: toMemberId(row.added_by),
    addedAt: new Date(row.added_at),
  };
}
