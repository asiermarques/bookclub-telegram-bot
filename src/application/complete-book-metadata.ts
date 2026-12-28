import { parseTitleAndAuthor } from "../domain/book-metadata.ts";
import type { Book } from "../domain/book.ts";
import type { ClubId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";

export interface CompleteBookMetadataInput {
  clubId: ClubId;
  /** The details request (bot prompt) the Member replied to. */
  requestId: number;
  text: string;
}

export type CompleteBookMetadataResult =
  | { kind: "completed"; book: Book }
  | { kind: "not_a_request" }
  | { kind: "already_completed" }
  | { kind: "invalid" };

/**
 * Any Member types a Book's "Title — Author" when its link couldn't be read (FR-005, BR-006).
 * Only a Book still without a title is completed, so a later reply never overwrites it.
 */
export class CompleteBookMetadata {
  constructor(private readonly books: BookRepository) {}

  async execute({ clubId, requestId, text }: CompleteBookMetadataInput): Promise<CompleteBookMetadataResult> {
    const book = await this.books.findByDetailsRequest(clubId, requestId);
    if (book === null) return { kind: "not_a_request" };
    if (book.title !== null) return { kind: "already_completed" };

    const details = parseTitleAndAuthor(text);
    if (details === null) return { kind: "invalid" };

    const metadata = { ...details, coverUrl: book.coverUrl, isbn: book.isbn };
    const saved = await this.books.saveMetadata(clubId, book.id, metadata, "manual");
    return saved === null ? { kind: "not_a_request" } : { kind: "completed", book: saved };
  }
}
