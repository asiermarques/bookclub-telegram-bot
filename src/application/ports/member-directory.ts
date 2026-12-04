import type { Member } from "../../domain/club.ts";

/** Member display names. Identity only: never used to query across Clubs (ADR 0004). */
export interface MemberDirectory {
  record(member: Member, at: Date): Promise<void>;
}
