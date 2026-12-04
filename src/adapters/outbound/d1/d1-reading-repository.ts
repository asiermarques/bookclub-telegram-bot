import type { BookReadings, ReadingRepository } from "../../../application/ports/reading-repository.ts";
import type { BookId } from "../../../domain/book.ts";
import { type ClubId, type MemberId, toMemberId } from "../../../domain/club.ts";
import type { ReadingStatus } from "../../../domain/reading.ts";
import { BOOK_COLUMNS, type BookRow, toBook } from "./book-row.ts";

/** One "?" per value: only placeholders are built into the SQL, values are always bound. */
const placeholders = (values: readonly unknown[]) => values.map(() => "?").join(", ");

const BOOK_COLUMNS_OF_B = BOOK_COLUMNS.split(", ")
  .map((column) => `b.${column}`)
  .join(", ");

/**
 * The Club's (status, Book) pairs among `statuses` with the time of their latest Reading, as the
 * subquery `g`, joined to the Club's Books (served by the readings_by_status index).
 */
const bookReadingsOf = (statuses: readonly ReadingStatus[]) =>
  `(SELECT status, book_id, MAX(updated_at) AS last_update FROM readings
    WHERE chat_id = ? AND status IN (${placeholders(statuses)}) GROUP BY status, book_id) g
   JOIN books b ON b.chat_id = ? AND b.id = g.book_id`;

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

  async countBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[]): Promise<number> {
    const row = await this.db
      .prepare(`SELECT COUNT(*) AS total FROM ${bookReadingsOf(statuses)}`)
      .bind(clubId, ...statuses, clubId)
      .first<{ total: number }>();
    return row?.total ?? 0;
  }

  async listBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[], { offset, limit }: { offset: number; limit: number }): Promise<BookReadings[]> {
    // Sections follow the order of `statuses`: CASE maps each bound status to its position.
    const sectionOrder = `CASE g.status ${statuses.map((_, index) => `WHEN ? THEN ${index}`).join(" ")} END`;
    const { results: page } = await this.db
      .prepare(
        `SELECT g.status AS reading_status, ${BOOK_COLUMNS_OF_B} FROM ${bookReadingsOf(statuses)}
         ORDER BY ${sectionOrder}, g.last_update DESC, g.book_id DESC LIMIT ? OFFSET ?`,
      )
      .bind(clubId, ...statuses, clubId, ...statuses, limit, offset)
      .all<BookRow & { reading_status: ReadingStatus }>();
    if (page.length === 0) return [];

    const bookIds = page.map((row) => row.id);
    const { results: members } = await this.db
      .prepare(
        `SELECT r.book_id, r.status, r.user_id, m.display_name FROM readings r
         LEFT JOIN members m ON m.user_id = r.user_id
         WHERE r.chat_id = ? AND r.status IN (${placeholders(statuses)}) AND r.book_id IN (${placeholders(bookIds)})
         ORDER BY r.updated_at, r.user_id`,
      )
      .bind(clubId, ...statuses, ...bookIds)
      .all<{ book_id: string; status: ReadingStatus; user_id: number; display_name: string | null }>();

    return page.map((row) => ({
      book: toBook(row),
      status: row.reading_status,
      members: members
        .filter((member) => member.book_id === row.id && member.status === row.reading_status)
        .map((member) => ({ id: toMemberId(member.user_id), displayName: member.display_name })),
    }));
  }
}
