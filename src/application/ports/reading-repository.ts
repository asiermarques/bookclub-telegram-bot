import type { Book, BookId } from "../../domain/book.ts";
import type { ClubId, MemberId } from "../../domain/club.ts";
import type { ReadingStatus } from "../../domain/reading.ts";

/** The Readings with one status on one Book: the Book and the Members who have that status on it. */
export interface BookReadings {
  book: Book;
  status: ReadingStatus;
  /** In the order they set the status. A null name: the Member is not in the member directory. */
  members: { id: MemberId; displayName: string | null }[];
}

/**
 * Readings of a Club. Every operation is scoped by a ClubId (ADR 0004). A Book's Readings are
 * removed together with the Book (`BookRepository.remove`).
 */
export interface ReadingRepository {
  /**
   * Sets the Member's status on the Book, replacing any previous one (idempotent), only if the
   * Book is in the Club. Returns false, storing nothing, when it isn't.
   */
  setStatus(clubId: ClubId, memberId: MemberId, bookId: BookId, status: ReadingStatus, at: Date): Promise<boolean>;

  /** Deletes the Member's Reading on the Book (idempotent). Returns false if they had none. */
  clearStatus(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean>;

  /** How many items `listBookReadings` has for these statuses: one per Book and status. */
  countBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[]): Promise<number>;

  /**
   * A slice of the Club's Readings with one of `statuses`, one item per Book and status: in the
   * order of `statuses`, then the most recently updated first, then by Book id (descending), so
   * pages are stable. Members are named with their current display name.
   */
  listBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[], range: { offset: number; limit: number }): Promise<BookReadings[]>;
}
