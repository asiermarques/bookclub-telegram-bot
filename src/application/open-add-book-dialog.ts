import type { ClubId, MemberId } from "../domain/club.ts";
import type { AddBookDialogs } from "./ports/add-book-dialogs.ts";
import type { Clock } from "./ports/system.ts";

/** A Member sent a bare /book_add: the bot waits for the Book's link from them (007 FR-002, FR-006). */
export class OpenAddBookDialog {
  constructor(
    private readonly dialogs: AddBookDialogs,
    private readonly clock: Clock,
  ) {}

  async execute({ clubId, memberId }: { clubId: ClubId; memberId: MemberId }): Promise<void> {
    await this.dialogs.open(clubId, memberId, this.clock.now());
  }
}
