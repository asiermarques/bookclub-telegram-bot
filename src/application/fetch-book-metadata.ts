import { normalizeBookMetadata } from "../domain/book-metadata.ts";
import type { Book, BookId } from "../domain/book.ts";
import type { ClubId } from "../domain/club.ts";
import type { BookMetadataExtractor } from "./ports/book-metadata-extractor.ts";
import type { BookRepository } from "./ports/book-repository.ts";

export type FetchBookMetadataResult =
  | { kind: "extracted"; book: Book }
  | { kind: "failed"; book: Book }
  | { kind: "already_in_club"; book: Book }
  | { kind: "gone" };

/**
 * Completes a newly added Book from its link (FR-003, FR-004). Runs after the bot has replied.
 * A Book whose ISBN is already in the Club is removed in favour of the existing one (FR-006).
 */
export class FetchBookMetadata {
  constructor(
    private readonly books: BookRepository,
    private readonly extractor: BookMetadataExtractor,
  ) {}

  async execute({ clubId, bookId }: { clubId: ClubId; bookId: BookId }): Promise<FetchBookMetadataResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "gone" };

    const metadata = normalizeBookMetadata((await this.extractor.extract(book.canonicalUrl)) ?? {});

    if (metadata.isbn !== null) {
      const existing = await this.books.findByIsbn(clubId, metadata.isbn);
      if (existing !== null && existing.id !== book.id) {
        await this.books.remove(clubId, book.id);
        return { kind: "already_in_club", book: existing };
      }
    }

    const status = metadata.title === null ? "failed" : "extracted";
    const saved = await this.books.saveMetadata(clubId, book.id, metadata, status);
    if (saved === null) return { kind: "gone" };
    return { kind: status, book: saved };
  }
}
