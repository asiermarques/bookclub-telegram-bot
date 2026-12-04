import { InlineKeyboard } from "grammy";
import { type Book, bookLabel } from "../../../domain/book.ts";
import { NEXT_PAGE, PREVIOUS_PAGE } from "./copy.ts";

export const REMOVE_PAGE_SIZE = 8;
const MAX_BUTTON_LABEL = 60;

/**
 * callback_data (≤ 64 bytes) carries only ids. The Club always comes from the chat (ADR 0004):
 * `rm:<bookId>` removes a Book; `rmp:<ownerId>:<page>` turns a page of the owner's list.
 */
export const REMOVE_BOOK_DATA = /^rm:([\w-]{1,48})$/;
export const REMOVE_PAGE_DATA = /^rmp:(\d{1,20}):(\d{1,4})$/;

function buttonLabel(book: Book): string {
  const label = bookLabel(book);
  return label.length <= MAX_BUTTON_LABEL ? label : `${label.slice(0, MAX_BUTTON_LABEL - 1)}…`;
}

/** One button per Book the owner added, REMOVE_PAGE_SIZE per page, with page navigation. */
export function removeKeyboard(books: Book[], ownerId: number, page: number): InlineKeyboard {
  const lastPage = Math.max(0, Math.ceil(books.length / REMOVE_PAGE_SIZE) - 1);
  const current = Math.min(Math.max(page, 0), lastPage);
  const keyboard = new InlineKeyboard();
  for (const book of books.slice(current * REMOVE_PAGE_SIZE, (current + 1) * REMOVE_PAGE_SIZE)) {
    keyboard.text(buttonLabel(book), `rm:${book.id}`).row();
  }
  if (current > 0) keyboard.text(PREVIOUS_PAGE, `rmp:${ownerId}:${current - 1}`);
  if (current < lastPage) keyboard.text(NEXT_PAGE, `rmp:${ownerId}:${current + 1}`);
  return keyboard;
}
