import type { AddBookDialogs } from "../../../application/ports/add-book-dialogs.ts";
import type { ClubId, MemberId } from "../../../domain/club.ts";

export class D1AddBookDialogs implements AddBookDialogs {
  constructor(private readonly db: D1Database) {}

  async open(clubId: ClubId, memberId: MemberId, openedAt: Date): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO add_book_dialogs (chat_id, user_id, opened_at) VALUES (?, ?, ?)
         ON CONFLICT (chat_id, user_id) DO UPDATE SET opened_at = excluded.opened_at`,
      )
      .bind(clubId, memberId, openedAt.toISOString())
      .run();
  }

  async isOpen(clubId: ClubId, memberId: MemberId): Promise<boolean> {
    return (await this.db.prepare("SELECT 1 FROM add_book_dialogs WHERE chat_id = ? AND user_id = ?").bind(clubId, memberId).first()) !== null;
  }

  async close(clubId: ClubId, memberId: MemberId): Promise<void> {
    await this.db.prepare("DELETE FROM add_book_dialogs WHERE chat_id = ? AND user_id = ?").bind(clubId, memberId).run();
  }
}
