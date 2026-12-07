import type { ClubId, MemberId } from "../domain/club.ts";
import type { AddBookDialogs } from "./ports/add-book-dialogs.ts";

/**
 * A Member taps Cancel on the add-book prompt (007 FR-005): their open dialog in the Club closes and
 * nothing is added. Idempotent. Closes the Member's current dialog, whichever prompt was tapped.
 */
export class CancelAddBookDialog {
  constructor(private readonly dialogs: AddBookDialogs) {}

  async execute({ clubId, memberId }: { clubId: ClubId; memberId: MemberId }): Promise<void> {
    await this.dialogs.close(clubId, memberId);
  }
}
