/** All user-facing bot copy (English, decided for the MVP). Keep it out of the domain. */

import type { ReadingStatus } from "../../../domain/reading.ts";
import type { Rating, RatingSummary } from "../../../domain/recommendation.ts";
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

/** A Book's name (title or link label) linked to its link. */
const linked = (url: string, name: string) => `<a href="${escapeHtml(url)}">${escapeHtml(name)}</a>`;

/** The public announcement of a new Book (007 US-001), as `adder` added `name` at `url`. */
export interface Announcement {
  adder: string;
  url: string;
  name: string;
}

const announce = ({ adder, url, name }: Announcement, rest: string) => `📚 ${escapeHtml(adder)} added ${linked(url, name)}${rest}`;

export const bookAddedFetchingDetails = (book: Announcement) => announce(book, " to the club. Fetching details…");

export const bookAdded = (book: Announcement, author: string | null) =>
  announce(book, `${author === null ? "" : ` by ${escapeHtml(author)}`} to the club.`);

export const bookAddedWithoutDetails = (book: Announcement) => announce(book, " to the club, but I couldn't read its details.");

/** Plain text: the private prompt of a bare ephemeral /book_add (007 US-003). */
export const ADD_LINK_PROMPT = "📚 Send me the book's link (https://…) and I'll add it to the club.";

/** Plain text: a private answer to the prompt that isn't a book link (007 US-003). */
export const ADD_LINK_INVALID = "That isn't a book link. Send me the book's link, starting with https://.";

/** The button on the add-book prompt that closes the dialog (007 US-004). */
export const CANCEL = "Cancel";

/** Plain text: the prompt once the Member tapped Cancel (007 US-004). */
export const ADD_CANCELLED = "Cancelled: no book added.";

export const bookAlreadyInClub = (label: string) => `This book is already in the club: ${b(label)}`;

const mention = (userId: number, name: string) => `<a href="tg://user?id=${userId}">${escapeHtml(name)}</a>`;

export const detailsRequest = (adderId: number, adderName: string, label: string) =>
  [
    `${mention(adderId, adderName)}, I couldn't read the details of ${b(label)}.`,
    "Reply to this message with <i>Title — Author</i> (any member can), for example:",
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
  /** The Book's Rating summary, when it has Recommendations (010 FR-001). */
  rating?: RatingSummary | undefined;
}

/** A Book's average Rating to one decimal and how many Recommendations it has, e.g. ★ 4.3 (3) (010 FR-001). */
export const ratingSummary = ({ average, count }: RatingSummary) => `★ ${average.toFixed(1)} (${count})`;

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
    const rating = entry.rating === undefined ? "" : ` · ${ratingSummary(entry.rating)}`;
    return `${firstNumber + index}. ${link}${author}${rating}`;
  });
  return [header, "", ...lines].join("\n");
}

export const READING_NOW = "Reading now";

export const HISTORY = "History";

/** HTML: a Readings view with no Readings to show (003 FR-004), hinting the matching status commands. */
export const NOBODY_READING_NOW = "Nobody in this club is reading or wants to read a book yet. Share yours with /book_reading or /book_want.";
export const NOTHING_IN_HISTORY = "Nobody in this club has finished or abandoned a book yet. Share yours with /book_done or /book_abandon.";

const READING_SECTIONS: Record<ReadingStatus, string> = {
  reading: "📖 <b>Reading</b>",
  want_to_read: "🔖 <b>Want to read</b>",
  finished: "✅ <b>Finished</b>",
  abandoned: "💤 <b>Abandoned</b>",
};

/** Member names are capped so a page of ten Books stays below Telegram's 4096-character limit. */
const MAX_MEMBER_NAME = 40;
const MAX_MEMBER_NAMES = 160;

/** HTML: as many of the plain-text `items` as fit in `max` characters (always the first), then how many more there are. */
function listWithMore(items: string[], max: number): string {
  const shown: string[] = [];
  let length = 0;
  for (const item of items) {
    const next = length + (shown.length > 0 ? 2 : 0) + item.length;
    if (shown.length > 0 && next > max) break;
    shown.push(item);
    length = next;
  }
  const hidden = items.length - shown.length;
  return `${escapeHtml(shown.join(", "))}${hidden > 0 ? ` and ${hidden} more` : ""}`;
}

const memberName = (name: string | null) => truncate(name ?? SOMEONE, MAX_MEMBER_NAME);

/** HTML: as many names as fit (always the first), then how many more Members there are. */
const memberNames = (names: (string | null)[]) => listWithMore(names.map(memberName), MAX_MEMBER_NAMES);

/** A Book on a Readings view and the Members (null: unknown name) with the section's status on it. */
export interface ReadingsEntry extends ShelfEntry {
  memberNames: (string | null)[];
}

/**
 * One page of a Readings view (003): header (view, page), then a section per status with Books
 * on this page, its heading repeated when it continues from the previous page.
 */
export function readingsMessage({
  heading,
  sections,
  page,
  pageCount,
}: { heading: string; sections: { status: ReadingStatus; entries: ReadingsEntry[] }[]; page: number; pageCount: number }): string {
  const header = `👥 <b>${escapeHtml(heading)}</b> · page ${page + 1} of ${pageCount}`;
  const blocks = sections.map(({ status, entries }) =>
    [
      READING_SECTIONS[status],
      ...entries.map((entry) => {
        const link = `<a href="${escapeHtml(entry.url)}">${escapeHtml(truncate(entry.name, MAX_SHELF_NAME))}</a>`;
        const author = entry.author === null ? "" : ` by ${escapeHtml(truncate(entry.author, MAX_SHELF_AUTHOR))}`;
        return `• ${link}${author} — ${memberNames(entry.memberNames)}`;
      }),
    ].join("\n"),
  );
  return [header, ...blocks].join("\n\n");
}

export const RECOMMENDED = "Recommended";

/** HTML: the Recommended view when no Book of the Club is recommended (010 FR-004). */
export const NOBODY_RECOMMENDED = "Nobody in this club has recommended a book yet. Recommend one with /book_recommend.";

/** Recommenders with their stars are capped so a page of ten Books stays below Telegram's 4096-character limit. */
const MAX_RECOMMENDERS = 180;

/** A recommended Book on the Recommended view and its recommenders (null: unknown name) with their Ratings. */
export interface RecommendationsEntry extends ShelfEntry {
  rating: RatingSummary;
  recommenders: { name: string | null; rating: Rating }[];
}

/**
 * One page of the Recommended view (010 FR-003): header (page), then each Book with its average
 * and count, and on the next line its recommenders with their stars.
 */
export function recommendationsMessage({ entries, page, pageCount }: { entries: RecommendationsEntry[]; page: number; pageCount: number }): string {
  const header = `⭐ <b>${RECOMMENDED}</b> · page ${page + 1} of ${pageCount}`;
  const blocks = entries.map((entry) => {
    const link = `<a href="${escapeHtml(entry.url)}">${escapeHtml(truncate(entry.name, MAX_SHELF_NAME))}</a>`;
    const author = entry.author === null ? "" : ` by ${escapeHtml(truncate(entry.author, MAX_SHELF_AUTHOR))}`;
    const recommenders = listWithMore(
      entry.recommenders.map(({ name, rating }) => `${memberName(name)} ${stars(rating)}`),
      MAX_RECOMMENDERS,
    );
    return `• ${link}${author} — ${ratingSummary(entry.rating)}\n${recommenders}`;
  });
  return [header, ...blocks].join("\n\n");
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

/** HTML: shown only to the Member who cleared their Reading status on a Book (006 US-003). */
export const readingCleared = (label: string) => `↩️ You cleared your status on ${b(label)}.`;

/** Plain text, a button toast (≤ 200 characters): "Clear my status" tapped by a Member without a Reading on the Book. */
export const noReadingToClear = (label: string) => `You have no status on ${truncate(label, 150)}.`;

/** Above the keyboard of the Club's Books shown by /book_recommend (008 FR-001). */
export const RECOMMEND_PROMPT = "Which book do you recommend to the club?";

/** A Rating as filled and empty stars, e.g. ★★★★☆ (008 UX requirements). */
export const stars = (rating: Rating) => "★".repeat(rating) + "☆".repeat(5 - rating);

/** HTML: the star picker for the picked Book (008 FR-002). */
export const ratingPrompt = (label: string) => `How many stars do you give ${b(label)}?`;

/** HTML: the private confirmation of a Member's first Recommendation of a Book (008 FR-003). */
export const recommendationSaved = (label: string, rating: Rating) => `⭐ You recommended ${b(label)} ${stars(rating)} to the club.`;

/** HTML: the private confirmation of a changed Rating; nothing is posted in the group (008 FR-004). */
export const ratingChanged = (label: string, rating: Rating) => `⭐ You changed your rating of ${b(label)} to ${stars(rating)}.`;

/** HTML: posted in the group for a Member's first Recommendation of a Book (008 FR-003). */
export const recommendationAnnounced = ({ member, url, name, author }: { member: string; url: string; name: string; author: string | null }, rating: Rating) =>
  `⭐ ${escapeHtml(member)} recommends ${linked(url, name)}${author === null ? "" : ` by ${escapeHtml(author)}`} ${stars(rating)}`;

/** The button on a Recommendation announcement (008 US-002). */
export const WITHDRAW = "Withdraw";

/** HTML: shown only to the Member who withdrew their Recommendation of a Book (008 FR-005). */
export const recommendationWithdrawn = (label: string) => `↩️ You withdrew your recommendation of ${b(label)}.`;

/** Plain text, a button alert: Withdraw tapped by a Member who isn't the recommender (008 BR-003). */
export const ONLY_RECOMMENDER_CAN_WITHDRAW = "Only the member who made this recommendation can withdraw it.";

/** Plain text, a button toast (≤ 200 characters): Withdraw tapped once the Recommendation is gone. */
export const nothingToWithdraw = (label: string) => `You have no recommendation of ${truncate(label, 150)} to withdraw.`;

/** Plain text (no parse_mode): the reply to a mention the bot doesn't understand. */
export const MENTION_HELP = ["Here's what I can do:", ...BOOK_COMMANDS.map((c) => `/${c.command} — ${c.description}`)].join("\n");
