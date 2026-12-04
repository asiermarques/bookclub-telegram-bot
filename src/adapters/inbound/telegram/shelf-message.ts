import { InlineKeyboard } from "grammy";
import type { ShelfPage } from "../../../application/list-shelf-books.ts";
import { SHELF_PAGE_SIZE } from "../../../application/list-shelf-books.ts";
import { bookLinkLabel } from "../../../domain/book.ts";
import { ALL_BOOKS, NO_BOOKS_IN_CLUB, MY_BOOKS, NEXT_PAGE, nothingAddedBy, PREVIOUS_PAGE, shelfHeading, shelfMessage, shownList } from "./copy.ts";

/**
 * callback_data (≤ 64 bytes) carries only ids and pages; the Club always comes from the chat (ADR 0004).
 * `sh:a:<page>` shows a page of all the Club's Books; `sh:m:<memberId>:<page>` a page of the Books
 * that Member added, whoever taps; `sh:me` the Books the tapper added (the "My books" toggle).
 */
export const SHELF_PAGE_DATA = /^sh:a:(\d{1,4})$/;
export const SHELF_MEMBER_PAGE_DATA = /^sh:m:(\d{1,20}):(\d{1,4})$/;
export const SHELF_MINE_DATA = "sh:me";

/** A Shelf page and, for a Member's list, that Member's name (null when unknown). */
export interface ShelfView {
  shelf: ShelfPage;
  adderName: string | null;
}

function pageData({ shelf }: ShelfView, page: number): string {
  return shelf.addedBy === null ? `sh:a:${page}` : `sh:m:${shelf.addedBy.id}:${page}`;
}

/** The Shelf page as an HTML message: titled Books show their author, untitled ones their link label. */
function shelfText(view: ShelfView): string {
  const { shelf } = view;
  const entries = shelf.books.map((book) => ({
    url: book.canonicalUrl,
    name: book.title ?? bookLinkLabel(book.canonicalUrl),
    author: book.title === null ? null : book.author,
  }));
  const heading = shelfHeading(shelf.addedBy === null ? undefined : view.adderName);
  return shelfMessage({ ...shelf, heading, entries, firstNumber: shelf.page * SHELF_PAGE_SIZE + 1 });
}

/** Paging buttons (when there is more than one page), then the "All books | My books" toggle. */
function shelfKeyboard(view: ShelfView): InlineKeyboard {
  const { page, pageCount, addedBy } = view.shelf;
  const keyboard = new InlineKeyboard();
  if (page > 0) keyboard.text(PREVIOUS_PAGE, pageData(view, page - 1));
  if (page < pageCount - 1) keyboard.text(NEXT_PAGE, pageData(view, page + 1));
  if (pageCount > 1) keyboard.row();
  const mine = addedBy !== null;
  return keyboard.text(mine ? ALL_BOOKS : shownList(ALL_BOOKS), "sh:a:0").text(mine ? shownList(MY_BOOKS) : MY_BOOKS, SHELF_MINE_DATA);
}

/**
 * What to send (or edit the message into) for a Shelf page: HTML text and buttons. A Club without
 * Books gets no buttons; an empty "mine" list keeps the toggle to switch back to all Books.
 */
export function shelfReply(view: ShelfView): { text: string; keyboard: InlineKeyboard | undefined } {
  if (view.shelf.total > 0) return { text: shelfText(view), keyboard: shelfKeyboard(view) };
  if (view.shelf.addedBy === null) return { text: NO_BOOKS_IN_CLUB, keyboard: undefined };
  return { text: nothingAddedBy(view.adderName), keyboard: shelfKeyboard(view) };
}
