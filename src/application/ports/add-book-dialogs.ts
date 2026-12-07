import type { ClubId, MemberId } from "../../domain/club.ts";

/**
 * Open add-book dialogs (007 US-003): a Member asked for a Book's link and the bot is waiting for
 * their answer. At most one per Member and Club, keyed by Club (ADR 0004).
 */
export interface AddBookDialogs {
  /** Opens the Member's dialog in the Club, replacing an open one. Idempotent. */
  open(clubId: ClubId, memberId: MemberId, openedAt: Date): Promise<void>;
  /** Whether the Member has an open dialog in the Club. */
  isOpen(clubId: ClubId, memberId: MemberId): Promise<boolean>;
  /** Closes the Member's dialog in the Club, if any. Idempotent. */
  close(clubId: ClubId, memberId: MemberId): Promise<void>;
}
