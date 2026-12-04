import type { MemberDirectory } from "../../../application/ports/member-directory.ts";
import type { Member } from "../../../domain/club.ts";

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
}
