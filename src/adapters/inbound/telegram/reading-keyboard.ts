import { InlineKeyboard } from "grammy";
import type { ShelfPage } from "../../../application/list-shelf-books.ts";
import type { ReadingStatus } from "../../../domain/reading.ts";
import { bookButtonLabel } from "./book-button.ts";
import { CLEAR_MY_STATUS, NEXT_PAGE, PREVIOUS_PAGE } from "./copy.ts";

/** One letter per Reading status, to keep callback_data short. */
const STATUS_CODES = { want_to_read: "w", reading: "r", finished: "f", abandoned: "a" } as const satisfies Record<ReadingStatus, string>;

/**
 * callback_data (≤ 64 bytes) carries only a status code, ids and pages; the Club always comes from
 * the chat (ADR 0004). `rd:<s>:<bookId>` sets status `<s>` on a Book for the tapper;
 * `rdp:<s>:<page>` turns a page of the keyboard, keeping its status; `rdc:<bookId>` clears the
 * tapper's status on a Book.
 */
export const READING_STATUS_DATA = /^rd:([wrfa]):([\w-]{1,48})$/;
export const READING_PAGE_DATA = /^rdp:([wrfa]):(\d{1,4})$/;
export const CLEAR_READING_DATA = /^rdc:([\w-]{1,48})$/;

export function statusOfCode(code: string): ReadingStatus {
  const entry = Object.entries(STATUS_CODES).find(([, letter]) => letter === code);
  if (entry === undefined) throw new Error(`Unknown Reading status code ${code}`);
  return entry[0] as ReadingStatus;
}

/** One button per Book of the page, each setting `status`, then the paging buttons. */
export function readingKeyboard(shelf: ShelfPage, status: ReadingStatus): InlineKeyboard {
  const code = STATUS_CODES[status];
  const keyboard = new InlineKeyboard();
  for (const book of shelf.books) keyboard.text(bookButtonLabel(book), `rd:${code}:${book.id}`).row();
  if (shelf.page > 0) keyboard.text(PREVIOUS_PAGE, `rdp:${code}:${shelf.page - 1}`);
  if (shelf.page < shelf.pageCount - 1) keyboard.text(NEXT_PAGE, `rdp:${code}:${shelf.page + 1}`);
  return keyboard;
}

/** Under a status confirmation: anyone who taps it clears their own status on the Book. */
export function clearStatusKeyboard(bookId: string): InlineKeyboard {
  return new InlineKeyboard().text(CLEAR_MY_STATUS, `rdc:${bookId}`);
}
