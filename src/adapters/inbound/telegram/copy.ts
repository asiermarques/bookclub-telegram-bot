/** All user-facing bot copy (English, decided for the MVP). Keep it out of the domain. */

import type { ReadingStatus } from "../../../domain/reading.ts";
import { BOOK_COMMANDS } from "./commands.ts";

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/** The reply to any private message (004 FR-007). Never names the Bot operators. */
export const PRIVATE_CHAT_NOTICE = "Hi! I'm a private book club bot: I only work in groups authorized by my operators.";

/** Posted before leaving a group that isn't an authorized Club (004 FR-002, FR-003). Never names the Bot operators. */
export const PRIVATE_BOT_NOTICE = "Sorry, I'm a private book club bot and I only work in groups authorized by my operators, so I'm leaving this group. 👋";

const b = (text: string) => `<b>${escapeHtml(text)}</b>`;

export const ADD_USAGE = [
  "Send /book_add followed by the book's link, for example:",
  "/book_add https://openlibrary.org/works/OL45804W",
  "",
  "Links must start with https://.",
].join("\n");

export const bookAddedFetchingDetails = (label: string) => `📚 Added ${b(label)} to the club. Fetching details…`;

export const bookAdded = (title: string, author: string | null) =>
  `📚 Added ${b(title)}${author === null ? "" : ` by ${escapeHtml(author)}`} to the club.`;

export const bookAddedWithoutDetails = (label: string) => `📚 Added ${b(label)} to the club, but I couldn't read its details.`;

export const bookAlreadyInClub = (label: string) => `This book is already in the club: ${b(label)}`;

const mention = (userId: number, name: string) => `<a href="tg://user?id=${userId}">${escapeHtml(name)}</a>`;

export const detailsRequest = (adderId: number, adderName: string, label: string) =>
  [
    `${mention(adderId, adderName)}, I couldn't read the details of ${b(label)}.`,
    "Reply to this message with <i>Title — Author</i>, for example:",
    "Dune — Frank Herbert",
  ].join("\n");

export const DETAILS_HINT = "Please reply with <i>Title — Author</i> (the author is optional), for example: Dune — Frank Herbert";

export const DETAILS_PLACEHOLDER = "Title — Author";

export const bookDetailsSaved = (title: string, author: string | null) =>
  `✅ Saved ${b(title)}${author === null ? "" : ` by ${escapeHtml(author)}`}.`;

export const REMOVE_PROMPT = "Which of your books do you want to remove?";

export const NOTHING_TO_REMOVE = "You haven't added any books to this club, so there's nothing to remove.";

export const bookRemoved = (label: string) => `🗑 Removed ${b(label)} from the club.`;

export const ONLY_ADDER_CAN_REMOVE = "Only the member who added this book can remove it.";

export const BOOK_NO_LONGER_EXISTS = "This book no longer exists.";

export const NOT_YOUR_LIST = "This list belongs to another member. Send /book_remove to see your books.";

export const PREVIOUS_PAGE = "« Previous";

export const NEXT_PAGE = "Next »";

export const ALL_BOOKS = "All books";

export const MY_BOOKS = "My books";

/** Marks the Shelf toggle button of the list being shown. */
export const shownList = (label: string) => `✓ ${label}`;

/** For a Club without Books: on the Shelf and instead of a Reading status keyboard (002 FR-005). */
export const NO_BOOKS_IN_CLUB = "There are no books in this club yet. Add one with /book_add followed by its link.";

/** Shelf entries are capped so a full page stays far below Telegram's 4096-character limit. */
const MAX_SHELF_NAME = 120;
const MAX_SHELF_AUTHOR = 60;

const truncate = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** A Book as listed on the Shelf: its name links to its canonical URL. */
export interface ShelfEntry {
  url: string;
  name: string;
  author: string | null;
}

/** A Member's name in an HTML message; used when a Member has no recorded name. */
const SOMEONE = "A member";

export const shelfHeading = (adderName: string | null | undefined) =>
  adderName === undefined ? "Books in this club" : `Books added by ${adderName ?? SOMEONE}`;

/** HTML: the "mine" list of a Member who added no Books. */
export const nothingAddedBy = (adderName: string | null) =>
  `${escapeHtml(adderName ?? SOMEONE)} hasn't added any books to this club yet. Add one with /book_add followed by its link.`;

export const booksCount = (total: number) => `${total} ${total === 1 ? "book" : "books"}`;

/** One page of the Shelf: header (total, page) and numbered entries continuing across pages. */
export function shelfMessage({
  heading,
  entries,
  total,
  page,
  pageCount,
  firstNumber,
}: { heading: string; entries: ShelfEntry[]; total: number; page: number; pageCount: number; firstNumber: number }): string {
  const header = `📚 <b>${escapeHtml(heading)}</b> · ${booksCount(total)} · page ${page + 1} of ${pageCount}`;
  const lines = entries.map((entry, index) => {
    const link = `<a href="${escapeHtml(entry.url)}">${escapeHtml(truncate(entry.name, MAX_SHELF_NAME))}</a>`;
    const author = entry.author === null ? "" : ` — ${escapeHtml(truncate(entry.author, MAX_SHELF_AUTHOR))}`;
    return `${firstNumber + index}. ${link}${author}`;
  });
  return [header, "", ...lines].join("\n");
}

const READING_PROMPTS: Record<ReadingStatus, string> = {
  want_to_read: "Which book do you want to read?",
  reading: "Which book are you reading?",
  finished: "Which book did you finish?",
  abandoned: "Which book did you abandon?",
};

/** Above the keyboard of the Club's Books shown by a Reading status command. */
export const readingPrompt = (status: ReadingStatus) => READING_PROMPTS[status];

const READING_SET: Record<ReadingStatus, (name: string, book: string) => string> = {
  want_to_read: (name, book) => `🔖 ${name} wants to read ${book}.`,
  reading: (name, book) => `📖 ${name} is reading ${book}.`,
  finished: (name, book) => `✅ ${name} finished ${book}.`,
  abandoned: (name, book) => `💤 ${name} abandoned ${book}.`,
};

/** HTML: posted in the group when a Member sets their Reading status on a Book (002 FR-004). */
export const readingSet = (memberName: string, label: string, status: ReadingStatus) =>
  READING_SET[status](escapeHtml(memberName), b(label));

/** The button on a status confirmation: clears the status of whoever taps it (002 US-003). */
export const CLEAR_MY_STATUS = "Clear my status";

/** HTML: posted in the group when a Member clears their Reading status on a Book. */
export const readingCleared = (memberName: string, label: string) => `↩️ ${escapeHtml(memberName)} cleared their status on ${b(label)}.`;

/** Plain text, a button toast (≤ 200 characters): "Clear my status" tapped by a Member without a Reading on the Book. */
export const noReadingToClear = (label: string) => `You have no status on ${truncate(label, 150)}.`;

/** Plain text (no parse_mode): the reply to a mention the bot doesn't understand. */
export const MENTION_HELP = ["Here's what I can do:", ...BOOK_COMMANDS.map((c) => `/${c.command} — ${c.description}`)].join("\n");
