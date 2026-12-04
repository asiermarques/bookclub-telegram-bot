/** All user-facing bot copy (English, decided for the MVP). Keep it out of the domain. */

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

/** Plain text (no parse_mode): the reply to a mention the bot doesn't understand. */
export const MENTION_HELP = ["Here's what I can do:", ...BOOK_COMMANDS.map((c) => `/${c.command} — ${c.description}`)].join("\n");
