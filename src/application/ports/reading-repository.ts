import type { BookId } from "../../domain/book.ts";
import type { ClubId, MemberId } from "../../domain/club.ts";
import type { ReadingStatus } from "../../domain/reading.ts";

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
}
