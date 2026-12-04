import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { ReadingRepository } from "./ports/reading-repository.ts";

export type ClearReadingStatusResult = { kind: "cleared"; book: Book } | { kind: "no_reading"; book: Book } | { kind: "book_not_found" };

/**
 * Takes back the Reading status of the Member who acted (002 FR-003, BR-002) on a Book of the
 * Club, leaving no Reading. A Book id from a button is only trusted once found in this Club (BR-003).
 */
export class ClearReadingStatus {
  constructor(
    private readonly books: BookRepository,
    private readonly readings: ReadingRepository,
  ) {}

  async execute({ clubId, memberId, bookId }: { clubId: ClubId; memberId: MemberId; bookId: BookId }): Promise<ClearReadingStatusResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "book_not_found" };
    const cleared = await this.readings.clearStatus(clubId, memberId, bookId);
    return { kind: cleared ? "cleared" : "no_reading", book };
  }
}
