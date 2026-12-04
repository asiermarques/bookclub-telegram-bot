import type { ClubAuthorizations } from "../../../application/ports/club-authorizations.ts";
import type { ClubId, MemberId } from "../../../domain/club.ts";

export class D1ClubAuthorizations implements ClubAuthorizations {
  constructor(private readonly db: D1Database) {}

  async grant(clubId: ClubId, by: MemberId, at: Date): Promise<void> {
    await this.db
      .prepare("INSERT INTO club_authorizations (chat_id, authorized_by, authorized_at) VALUES (?, ?, ?) ON CONFLICT (chat_id) DO NOTHING")
      .bind(clubId, by, at.toISOString())
      .run();
  }

  async revoke(clubId: ClubId): Promise<void> {
    await this.db.prepare("DELETE FROM club_authorizations WHERE chat_id = ?").bind(clubId).run();
  }

  async isAuthorized(clubId: ClubId): Promise<boolean> {
    return (await this.db.prepare("SELECT 1 FROM club_authorizations WHERE chat_id = ?").bind(clubId).first()) !== null;
  }
}
