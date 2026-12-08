import type { ClubMigration } from "../../../application/ports/club-migration.ts";
import type { ClubId } from "../../../domain/club.ts";

export class D1ClubMigration implements ClubMigration {
  constructor(private readonly db: D1Database) {}

  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    // One batch = one transaction. Rows that would collide with a row the new Club already has
    // (a Book with the same link or ISBN, its own authorization, or a Member's open add-book dialog) are skipped by OR IGNORE and
    // then dropped. Readings and Recommendations follow their Books once those moved; those of a
    // dropped Book go too.
    await this.db.batch([
      this.db.prepare("UPDATE OR IGNORE books SET chat_id = ? WHERE chat_id = ?").bind(to, from),
      this.db.prepare("DELETE FROM books WHERE chat_id = ?").bind(from),
      this.db
        .prepare(
          `UPDATE OR IGNORE readings SET chat_id = ?
           WHERE chat_id = ? AND book_id IN (SELECT id FROM books WHERE chat_id = ?)`,
        )
        .bind(to, from, to),
      this.db.prepare("DELETE FROM readings WHERE chat_id = ?").bind(from),
      this.db
        .prepare(
          `UPDATE OR IGNORE recommendations SET chat_id = ?
           WHERE chat_id = ? AND book_id IN (SELECT id FROM books WHERE chat_id = ?)`,
        )
        .bind(to, from, to),
      this.db.prepare("DELETE FROM recommendations WHERE chat_id = ?").bind(from),
      this.db.prepare("UPDATE OR IGNORE club_authorizations SET chat_id = ? WHERE chat_id = ?").bind(to, from),
      this.db.prepare("DELETE FROM club_authorizations WHERE chat_id = ?").bind(from),
      this.db.prepare("UPDATE OR IGNORE add_book_dialogs SET chat_id = ? WHERE chat_id = ?").bind(to, from),
      this.db.prepare("DELETE FROM add_book_dialogs WHERE chat_id = ?").bind(from),
    ]);
  }
}
