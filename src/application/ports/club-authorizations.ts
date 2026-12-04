import type { ClubId, MemberId } from "../../domain/club.ts";

/** Which groups a Bot operator authorized as Clubs (requisites 004). Keyed by Club (ADR 0004). */
export interface ClubAuthorizations {
  /** Records that `by` authorized the Club. Idempotent: an existing authorization is kept as is. */
  grant(clubId: ClubId, by: MemberId, at: Date): Promise<void>;
  /** Forgets the Club's authorization, if any. The Club's other data is untouched. */
  revoke(clubId: ClubId): Promise<void>;
  /** Whether a Bot operator authorized the Club (a single lookup by its id). */
  isAuthorized(clubId: ClubId): Promise<boolean>;
}
