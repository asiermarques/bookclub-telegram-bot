import type { ReadingRepository } from "../../../application/ports/reading-repository.ts";
import type { BookId } from "../../../domain/book.ts";
import type { ClubId, MemberId } from "../../../domain/club.ts";
import type { ReadingStatus } from "../../../domain/reading.ts";

export class D1ReadingRepository implements ReadingRepository {
  constructor(private readonly db: D1Database) {}

  async setStatus(clubId: ClubId, memberId: MemberId, bookId: BookId, status: ReadingStatus, at: Date): Promise<boolean> {
    // One statement: the row is only written while the Book is in the Club, and a retried update
    // (Telegram redelivery) just rewrites the same row (ADR 0001).
    const result = await this.db
      .prepare(
        `INSERT INTO readings (chat_id, user_id, book_id, status, updated_at)
         SELECT chat_id, ?, id, ?, ? FROM books WHERE chat_id = ? AND id = ?
         ON CONFLICT (chat_id, user_id, book_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
      )
      .bind(memberId, status, at.toISOString(), clubId, bookId)
      .run();
    return result.meta.changes > 0;
  }

  async clearStatus(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM readings WHERE chat_id = ? AND user_id = ? AND book_id = ?")
      .bind(clubId, memberId, bookId)
      .run();
    return result.meta.changes > 0;
  }
}
