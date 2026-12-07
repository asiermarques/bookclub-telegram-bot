import type { ClubId, Member } from "../domain/club.ts";
import type { AddBook, AddBookResult } from "./add-book.ts";
import type { AddBookDialogs } from "./ports/add-book-dialogs.ts";

export type AnswerAddBookDialogResult = AddBookResult | { kind: "no_dialog" };

/**
 * A Member answers their open add-book dialog with a link (007 FR-003, FR-004): the Book is added
 * as with /book_add <url>. Only an added Book closes the dialog; mistakes keep it open.
 */
export class AnswerAddBookDialog {
  constructor(
    private readonly dialogs: AddBookDialogs,
    private readonly addBook: AddBook,
  ) {}

  async execute({ clubId, member, text }: { clubId: ClubId; member: Member; text: string }): Promise<AnswerAddBookDialogResult> {
    if (!(await this.dialogs.isOpen(clubId, member.id))) return { kind: "no_dialog" };

    const result = await this.addBook.execute({ clubId, member, link: text.trim() });
    if (result.kind === "added") await this.dialogs.close(clubId, member.id);
    return result;
  }
}
