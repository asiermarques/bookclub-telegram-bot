import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";

export type RemoveBookResult = { kind: "removed"; book: Book } | { kind: "not_adder" } | { kind: "not_found" };

/**
 * Only the Member who added a Book can remove it (BR-004). Removing a Book must also remove its
 * Readings (BR-005) once Readings exist (requirement 002).
 */
export class RemoveBook {
  constructor(private readonly books: BookRepository) {}

  async execute({ clubId, bookId, memberId }: { clubId: ClubId; bookId: BookId; memberId: MemberId }): Promise<RemoveBookResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "not_found" };
    if (book.addedBy !== memberId) return { kind: "not_adder" };
    const removed = await this.books.remove(clubId, bookId);
    return removed ? { kind: "removed", book } : { kind: "not_found" };
  }
}
