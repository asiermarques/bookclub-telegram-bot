import type { BookId } from "../domain/book.ts";
import type { ClubId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";

/** Records that the adder was asked for a Book's title and author (FR-005). */
export class RequestBookDetails {
  constructor(private readonly books: BookRepository) {}

  async execute({ clubId, bookId, requestId }: { clubId: ClubId; bookId: BookId; requestId: number }): Promise<void> {
    await this.books.linkDetailsRequest(clubId, bookId, requestId);
  }
}
