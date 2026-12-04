import type { MemberDirectory } from "../../../application/ports/member-directory.ts";
import type { Member, MemberId } from "../../../domain/club.ts";

export class D1MemberDirectory implements MemberDirectory {
  constructor(private readonly db: D1Database) {}

  async record(member: Member, at: Date): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO members (user_id, display_name, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name, updated_at = excluded.updated_at`,
      )
      .bind(member.id, member.displayName, at.toISOString())
      .run();
  }

  async displayNameOf(memberId: MemberId): Promise<string | null> {
    const row = await this.db.prepare("SELECT display_name FROM members WHERE user_id = ?").bind(memberId).first<{ display_name: string }>();
    return row?.display_name ?? null;
  }
}
