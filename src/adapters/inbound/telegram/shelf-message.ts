import { InlineKeyboard } from "grammy";
import type { ShelfPage } from "../../../application/list-shelf-books.ts";
import { SHELF_PAGE_SIZE } from "../../../application/list-shelf-books.ts";
import type { ShelfReadingsPage, ShelfReadingsView } from "../../../application/list-shelf-readings.ts";
import type { ShelfRecommendationsPage } from "../../../application/list-shelf-recommendations.ts";
import type { BookReadings } from "../../../application/ports/reading-repository.ts";
import type { BookRecommendations } from "../../../application/ports/recommendation-repository.ts";
import { type Book, bookLinkLabel } from "../../../domain/book.ts";
import type { ReadingStatus } from "../../../domain/reading.ts";
import type { RatingSummary } from "../../../domain/recommendation.ts";
import {
  ALL_BOOKS,
  HISTORY,
  MY_BOOKS,
  NEXT_PAGE,
  NO_BOOKS_IN_CLUB,
  NOBODY_READING_NOW,
  NOBODY_RECOMMENDED,
  NOTHING_IN_HISTORY,
  nothingAddedBy,
  PREVIOUS_PAGE,
  READING_NOW,
  readingsMessage,
  type ReadingsEntry,
  RECOMMENDED,
  type RecommendationsEntry,
  recommendationsMessage,
  type ShelfEntry,
  shelfHeading,
  shelfMessage,
  shownList,
} from "./copy.ts";

/**
 * callback_data (≤ 64 bytes) carries only ids and pages; the Club always comes from the chat (ADR 0004).
 * `sh:a:<page>` shows a page of all the Club's Books; `sh:m:<memberId>:<page>` a page of the Books
 * that Member added, whoever taps; `sh:me` the Books the tapper added (the "My books" toggle);
 * `sh:r:<page>` a page of the Reading now view and `sh:h:<page>` of the History view (003);
 * `sh:s:<page>` a page of the Recommended view (010).
 */
export const SHELF_PAGE_DATA = /^sh:a:(\d{1,4})$/;
export const SHELF_MEMBER_PAGE_DATA = /^sh:m:(\d{1,20}):(\d{1,4})$/;
export const SHELF_MINE_DATA = "sh:me";
export const SHELF_READINGS_DATA = /^sh:([rh]):(\d{1,4})$/;
export const SHELF_RECOMMENDED_DATA = /^sh:s:(\d{1,4})$/;

const VIEW_CODES = { reading_now: "r", history: "h" } as const satisfies Record<ShelfReadingsView, string>;

export function viewOfCode(code: string): ShelfReadingsView {
  return code === VIEW_CODES.history ? "history" : "reading_now";
}

/** What to send, or edit a message into: HTML text and its buttons, if any. */
export interface ShelfReply {
  text: string;
  keyboard: InlineKeyboard | undefined;
}

/** A Shelf page and, for a Member's list, that Member's name (null when unknown). */
export interface ShelfView {
  shelf: ShelfPage;
  adderName: string | null;
}

/** The Shelf list a message shows, marked with ✓ on the toggle. */
type ShownList = "all" | "mine" | ShelfReadingsView | "recommended";

const entryOf = (book: Book, rating?: RatingSummary): ShelfEntry => ({
  url: book.canonicalUrl,
  name: book.title ?? bookLinkLabel(book.canonicalUrl),
  author: book.title === null ? null : book.author,
  rating,
});

/** « Previous / Next » on one row (when there is more than one page), then the toggle's three rows. */
function shelfKeyboard({ page, pageCount }: { page: number; pageCount: number }, pageData: (page: number) => string, shown: ShownList): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (page > 0) keyboard.text(PREVIOUS_PAGE, pageData(page - 1));
  if (page < pageCount - 1) keyboard.text(NEXT_PAGE, pageData(page + 1));
  if (pageCount > 1) keyboard.row();
  const mark = (label: string, list: ShownList) => (list === shown ? shownList(label) : label);
  return keyboard
    .text(mark(ALL_BOOKS, "all"), "sh:a:0")
    .text(mark(MY_BOOKS, "mine"), SHELF_MINE_DATA)
    .row()
    .text(mark(READING_NOW, "reading_now"), `sh:${VIEW_CODES.reading_now}:0`)
    .text(mark(HISTORY, "history"), `sh:${VIEW_CODES.history}:0`)
    .row()
    .text(mark(RECOMMENDED, "recommended"), "sh:s:0");
}

/** The Shelf page as an HTML message: titled Books show their author, untitled ones their link label. */
function shelfText({ shelf, adderName }: ShelfView): string {
  const heading = shelfHeading(shelf.addedBy === null ? undefined : adderName);
  return shelfMessage({ ...shelf, heading, entries: shelf.books.map((book) => entryOf(book, shelf.ratings.get(book.id))), firstNumber: shelf.page * SHELF_PAGE_SIZE + 1 });
}

/**
 * A page of the Club's Books, or of one Member's. A Club without Books gets no buttons; an empty
 * "mine" list keeps the toggle to switch back to all Books.
 */
export function shelfReply(view: ShelfView): ShelfReply {
  const { shelf } = view;
  const addedBy = shelf.addedBy;
  const keyboard = () =>
    addedBy === null ? shelfKeyboard(shelf, (page) => `sh:a:${page}`, "all") : shelfKeyboard(shelf, (page) => `sh:m:${addedBy.id}:${page}`, "mine");
  if (shelf.total > 0) return { text: shelfText(view), keyboard: keyboard() };
  if (addedBy === null) return { text: NO_BOOKS_IN_CLUB, keyboard: undefined };
  return { text: nothingAddedBy(view.adderName), keyboard: keyboard() };
}

/** Consecutive items with the same status form a section (the use case lists them section by section). */
function sectionsOf(bookReadings: BookReadings[]) {
  const sections: { status: ReadingStatus; entries: ReadingsEntry[] }[] = [];
  for (const { book, status, members } of bookReadings) {
    const entry = { ...entryOf(book), memberNames: members.map((member) => member.displayName) };
    const last = sections.at(-1);
    if (last?.status === status) last.entries.push(entry);
    else sections.push({ status, entries: [entry] });
  }
  return sections;
}

/**
 * A page of the Reading now or History view (003 US-002–US-004). With no Readings to show it hints
 * the status commands and keeps the toggle; a Club without Books gets the /book_add hint, no buttons.
 */
export function shelfReadingsReply(result: ShelfReadingsPage): ShelfReply {
  if (result.kind === "no_books") return { text: NO_BOOKS_IN_CLUB, keyboard: undefined };
  const keyboard = shelfKeyboard(result, (page) => `sh:${VIEW_CODES[result.view]}:${page}`, result.view);
  if (result.total === 0) return { text: result.view === "reading_now" ? NOBODY_READING_NOW : NOTHING_IN_HISTORY, keyboard };
  const heading = result.view === "reading_now" ? READING_NOW : HISTORY;
  return { text: readingsMessage({ ...result, heading, sections: sectionsOf(result.bookReadings) }), keyboard };
}

const recommendationsEntryOf = ({ book, rating, recommenders }: BookRecommendations): RecommendationsEntry => ({
  ...entryOf(book),
  rating,
  recommenders: recommenders.map((recommender) => ({ name: recommender.displayName, rating: recommender.rating })),
});

/**
 * A page of the Recommended view (010 FR-003, FR-004). With no recommended Books it hints
 * /book_recommend and keeps the toggle; a Club without Books gets the /book_add hint, no buttons.
 */
export function shelfRecommendationsReply(result: ShelfRecommendationsPage): ShelfReply {
  if (result.kind === "no_books") return { text: NO_BOOKS_IN_CLUB, keyboard: undefined };
  const keyboard = shelfKeyboard(result, (page) => `sh:s:${page}`, "recommended");
  if (result.total === 0) return { text: NOBODY_RECOMMENDED, keyboard };
  return { text: recommendationsMessage({ ...result, entries: result.bookRecommendations.map(recommendationsEntryOf) }), keyboard };
}
