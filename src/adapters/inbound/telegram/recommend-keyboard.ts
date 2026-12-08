import { InlineKeyboard } from "grammy";
import type { ShelfPage } from "../../../application/list-shelf-books.ts";
import { type Rating, toRating } from "../../../domain/recommendation.ts";
import { bookButtonLabel } from "./book-button.ts";
import { NEXT_PAGE, PREVIOUS_PAGE, stars, WITHDRAW } from "./copy.ts";

/**
 * callback_data (≤ 64 bytes) carries only ids, pages and a Rating; the Club always comes from the
 * chat (ADR 0004). `rc:<bookId>` opens the star picker for a Book; `rcp:<page>` turns a page of the
 * Book keyboard; `rcs:<bookId>:<n>` recommends the Book with `n` stars for the tapper;
 * `rcw:<memberId>:<bookId>` withdraws that Member's Recommendation of the Book, for them only. The
 * button names the recommender: with the Book alone, another Member's tap would withdraw their own.
 */
export const RECOMMEND_BOOK_DATA = /^rc:([\w-]{1,48})$/;
export const RECOMMEND_PAGE_DATA = /^rcp:(\d{1,4})$/;
export const RATE_BOOK_DATA = /^rcs:([\w-]{1,48}):([1-5])$/;
export const WITHDRAW_RECOMMENDATION_DATA = /^rcw:(\d{1,15}):([\w-]{1,48})$/;

export function ratingOfCode(code: string): Rating {
  const rating = toRating(Number(code));
  if (rating === null) throw new Error(`Unknown Rating code ${code}`);
  return rating;
}

/** One button per Book of the page, each opening the star picker, then the paging buttons. */
export function recommendKeyboard(shelf: ShelfPage): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const book of shelf.books) keyboard.text(bookButtonLabel(book), `rc:${book.id}`).row();
  if (shelf.page > 0) keyboard.text(PREVIOUS_PAGE, `rcp:${shelf.page - 1}`);
  if (shelf.page < shelf.pageCount - 1) keyboard.text(NEXT_PAGE, `rcp:${shelf.page + 1}`);
  return keyboard;
}

/** The star picker for a Book: one row per Rating, the most stars first. */
export function ratingKeyboard(bookId: string): InlineKeyboard {
  return InlineKeyboard.from(([5, 4, 3, 2, 1] as const).map((rating) => [InlineKeyboard.text(stars(rating), `rcs:${bookId}:${rating}`)]));
}

/** Under a Recommendation announcement: only its recommender can withdraw it (008 US-002). */
export function withdrawKeyboard(recommenderId: number, bookId: string): InlineKeyboard {
  return new InlineKeyboard().text(WITHDRAW, `rcw:${recommenderId}:${bookId}`);
}
