import type { Book, BookId } from "../domain/book.ts";
import type { ClubId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";

export type PickBookToRecommendResult = { kind: "rate"; book: Book } | { kind: "book_not_found" };

/**
 * A Member picked a Book to recommend (008 FR-002): the Book to ask a Rating for, if it is still in
 * the Club (FR-006). A Book id from a button is only trusted once found in this Club (ADR 0004).
 */
export class PickBookToRecommend {
  constructor(private readonly books: BookRepository) {}

  async execute({ clubId, bookId }: { clubId: ClubId; bookId: BookId }): Promise<PickBookToRecommendResult> {
    const book = await this.books.findById(clubId, bookId);
    return book === null ? { kind: "book_not_found" } : { kind: "rate", book };
  }
}
