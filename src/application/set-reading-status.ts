import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, Member } from "../domain/club.ts";
import type { ReadingStatus } from "../domain/reading.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { MemberDirectory } from "./ports/member-directory.ts";
import type { ReadingRepository } from "./ports/reading-repository.ts";
import type { Clock } from "./ports/system.ts";

export type SetReadingStatusResult = { kind: "set"; book: Book; status: ReadingStatus } | { kind: "book_not_found" };

/**
 * Sets the Reading status of the Member who acted (002 BR-002) on a Book of the Club, replacing
 * any previous one (BR-001). A Book id from a button is only trusted once found in this Club (BR-003).
 */
export class SetReadingStatus {
  constructor(
    private readonly books: BookRepository,
    private readonly readings: ReadingRepository,
    private readonly members: MemberDirectory,
    private readonly clock: Clock,
  ) {}

  async execute({ clubId, member, bookId, status }: { clubId: ClubId; member: Member; bookId: BookId; status: ReadingStatus }): Promise<SetReadingStatusResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "book_not_found" };
    const now = this.clock.now();
    // The write re-checks the Book, so a Book removed meanwhile never gets an orphan Reading.
    if (!(await this.readings.setStatus(clubId, member.id, bookId, status, now))) return { kind: "book_not_found" };
    await this.members.record(member, now);
    return { kind: "set", book, status };
  }
}
