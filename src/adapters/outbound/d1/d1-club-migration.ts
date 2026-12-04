import type { ClubMigration } from "../../../application/ports/club-migration.ts";
import type { ClubId } from "../../../domain/club.ts";

export class D1ClubMigration implements ClubMigration {
  constructor(private readonly db: D1Database) {}

  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    // One batch = one transaction. Rows that would collide with a row the new Club already has
    // (a Book with the same link or ISBN, or its own authorization) are skipped by OR IGNORE and
    // then dropped.
    await this.db.batch([
      this.db.prepare("UPDATE OR IGNORE books SET chat_id = ? WHERE chat_id = ?").bind(to, from),
      this.db.prepare("DELETE FROM books WHERE chat_id = ?").bind(from),
      this.db.prepare("UPDATE OR IGNORE club_authorizations SET chat_id = ? WHERE chat_id = ?").bind(to, from),
      this.db.prepare("DELETE FROM club_authorizations WHERE chat_id = ?").bind(from),
    ]);
  }
}
