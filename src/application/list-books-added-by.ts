import type { Book } from "../domain/book.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";

/** The Books a Member can remove: the ones they added in this Club (FR-007, BR-004). */
export class ListBooksAddedBy {
  constructor(private readonly books: BookRepository) {}

  execute({ clubId, memberId }: { clubId: ClubId; memberId: MemberId }): Promise<Book[]> {
    return this.books.listAddedBy(clubId, memberId);
  }
}
