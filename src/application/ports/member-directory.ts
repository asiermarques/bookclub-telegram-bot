import type { Member, MemberId } from "../../domain/club.ts";

/** Member display names. Identity only: never used to query across Clubs (ADR 0004). */
export interface MemberDirectory {
  record(member: Member, at: Date): Promise<void>;
  /** The Member's latest recorded display name, or null if they were never recorded. */
  displayNameOf(memberId: MemberId): Promise<string | null>;
}
