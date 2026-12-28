import { type Api, Bot, type Context, GrammyError, type InlineKeyboard } from "grammy";
import type { BotFullInfo, ChatMember, Message, User } from "grammy/types";
import type { AddBook } from "../../../application/add-book.ts";
import type { AnswerAddBookDialog } from "../../../application/answer-add-book-dialog.ts";
import type { CancelAddBookDialog } from "../../../application/cancel-add-book-dialog.ts";
import type { OpenAddBookDialog } from "../../../application/open-add-book-dialog.ts";
import type { AuthorizeClub } from "../../../application/authorize-club.ts";
import type { ClearReadingStatus } from "../../../application/clear-reading-status.ts";
import type { CheckClubAuthorization } from "../../../application/check-club-authorization.ts";
import type { CompleteBookMetadata } from "../../../application/complete-book-metadata.ts";
import type { FetchBookMetadata } from "../../../application/fetch-book-metadata.ts";
import type { ListBooksAddedBy } from "../../../application/list-books-added-by.ts";
import type { ListShelfBooks, ShelfPage } from "../../../application/list-shelf-books.ts";
import type { ListShelfReadings } from "../../../application/list-shelf-readings.ts";
import type { ListShelfRecommendations } from "../../../application/list-shelf-recommendations.ts";
import type { MigrateClub } from "../../../application/migrate-club.ts";
import type { PickBookToRecommend } from "../../../application/pick-book-to-recommend.ts";
import type { RecommendBook } from "../../../application/recommend-book.ts";
import type { RemoveBook } from "../../../application/remove-book.ts";
import type { RequestBookDetails } from "../../../application/request-book-details.ts";
import type { RevokeClubAuthorization } from "../../../application/revoke-club-authorization.ts";
import type { SetReadingStatus } from "../../../application/set-reading-status.ts";
import type { WithdrawRecommendation } from "../../../application/withdraw-recommendation.ts";
import { type Book, bookLabel } from "../../../domain/book.ts";
import { type ClubId, type Member, type MemberId, toClubId, toMemberId } from "../../../domain/club.ts";
import type { ReadingStatus } from "../../../domain/reading.ts";
import { CANCEL_ADD_DATA, cancelAddKeyboard } from "./add-book-keyboard.ts";
import {
  ADD_CANCELLED,
  ADD_LINK_INVALID,
  ADD_LINK_PROMPT,
  ADD_USAGE,
  type Announcement,
  bookAdded,
  bookAddedFetchingDetails,
  bookAddedWithoutDetails,
  bookAlreadyInClub,
  BOOK_NO_LONGER_EXISTS,
  bookDetailsSaved,
  bookRemoved,
  DETAILS_HINT,
  DETAILS_PLACEHOLDER,
  detailsRequest,
  MENTION_HELP,
  NO_BOOKS_IN_CLUB,
  noReadingToClear,
  NOT_YOUR_LIST,
  NOTHING_TO_REMOVE,
  nothingToWithdraw,
  ONLY_ADDER_CAN_REMOVE,
  ONLY_RECOMMENDER_CAN_WITHDRAW,
  PRIVATE_BOT_NOTICE,
  PRIVATE_CHAT_NOTICE,
  ratingChanged,
  ratingPrompt,
  RECOMMEND_PROMPT,
  recommendationAnnounced,
  recommendationSaved,
  recommendationWithdrawn,
  readingCleared,
  readingPrompt,
  readingSet,
  REMOVE_PROMPT,
} from "./copy.ts";
import { textAfterBotMention } from "./mention.ts";
import {
  CLEAR_READING_DATA,
  clearStatusKeyboard,
  READING_PAGE_DATA,
  READING_STATUS_DATA,
  readingKeyboard,
  statusOfCode,
} from "./reading-keyboard.ts";
import {
  RATE_BOOK_DATA,
  ratingKeyboard,
  ratingOfCode,
  RECOMMEND_BOOK_DATA,
  RECOMMEND_PAGE_DATA,
  recommendKeyboard,
  WITHDRAW_RECOMMENDATION_DATA,
  withdrawKeyboard,
} from "./recommend-keyboard.ts";
import { REMOVE_BOOK_DATA, REMOVE_PAGE_DATA, removeKeyboard } from "./remove-keyboard.ts";
import {
  SHELF_MEMBER_PAGE_DATA,
  SHELF_MINE_DATA,
  SHELF_PAGE_DATA,
  SHELF_READINGS_DATA,
  SHELF_RECOMMENDED_DATA,
  type ShelfReply,
  shelfReadingsReply,
  shelfRecommendationsReply,
  shelfReply,
  viewOfCode,
} from "./shelf-message.ts";

export interface BotUseCases {
  addBook: AddBook;
  openAddBookDialog: OpenAddBookDialog;
  answerAddBookDialog: AnswerAddBookDialog;
  cancelAddBookDialog: CancelAddBookDialog;
  migrateClub: MigrateClub;
  authorizeClub: AuthorizeClub;
  revokeClubAuthorization: RevokeClubAuthorization;
  checkClubAuthorization: CheckClubAuthorization;
  fetchBookMetadata: FetchBookMetadata;
  requestBookDetails: RequestBookDetails;
  completeBookMetadata: CompleteBookMetadata;
  listBooksAddedBy: ListBooksAddedBy;
  removeBook: RemoveBook;
  listShelfBooks: ListShelfBooks;
  listShelfReadings: ListShelfReadings;
  listShelfRecommendations: ListShelfRecommendations;
  setReadingStatus: SetReadingStatus;
  clearReadingStatus: ClearReadingStatus;
  pickBookToRecommend: PickBookToRecommend;
  recommendBook: RecommendBook;
  withdrawRecommendation: WithdrawRecommendation;
}

export interface BotDependencies {
  token: string;
  botInfo: BotFullInfo;
  useCases: BotUseCases;
  /** Keeps the Worker alive for work done after replying (ctx.waitUntil). */
  waitUntil(task: Promise<unknown>): void;
}

const HTML = { parse_mode: "HTML" } as const;
const NO_PREVIEW = { ...HTML, link_preview_options: { is_disabled: true } } as const;

/** A Book announcement shows Telegram's preview of the Book's link, also once edited (007 US-001). */
const previewing = (url: string) => ({ ...HTML, link_preview_options: { url } });

/** The /book_add exchange, so background work can edit the announcement and address the adder. */
interface AddExchange {
  chatId: number;
  ackMessageId: number;
  adder: User;
}

/** A Member's message in a Club: what the /book_* handlers need, whether from a command or a mention. */
type ClubMessageContext = Context & { chat: { id: number }; from: User; msg: { message_id: number } };

/** A button tap on a message in a Club. */
type CallbackContext = Context & { chat: { id: number }; from: User };

/** A Shelf message to send or to edit a message into: HTML text and its send/edit options. */
type ShelfMessage = { text: string; options: typeof NO_PREVIEW & { reply_markup?: InlineKeyboard } };

function shelfMessage({ text, keyboard }: ShelfReply): ShelfMessage {
  return { text, options: { ...NO_PREVIEW, ...(keyboard ? { reply_markup: keyboard } : {}) } };
}

/** The Club is always the chat the update came from (ADR 0004), never user input. */
function clubOf(ctx: Context & { chat: { id: number } }): ClubId {
  return toClubId(ctx.chat.id);
}

function memberOf(user: User): Member {
  const displayName = [user.first_name, user.last_name].filter(Boolean).join(" ");
  return { id: toMemberId(user.id), displayName };
}

/** What the announcement of a new Book says: who added it, and its name linked to its link. */
function announcement(adder: User, book: Book, name: string): Announcement {
  return { adder: memberOf(adder).displayName, url: book.canonicalUrl, name };
}

/** Whether a chat member status means the bot is in the group. */
function isInGroup(member: ChatMember): boolean {
  switch (member.status) {
    case "creator":
    case "administrator":
    case "member":
      return true;
    case "restricted":
      return member.is_member;
    case "left":
    case "kicked":
      return false;
  }
}

/**
 * Bot API calls made while refusing a group are best effort: a failure must neither stop the bot
 * from leaving (004 EDGE-001) nor fail the webhook, which Telegram would then retry forever.
 */
async function bestEffort(what: string, call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (error) {
    console.warn(`Refusing a group: ${what} failed`, error);
  }
}

/** Telegram refuses an edit that changes nothing (e.g. a page tapped twice); that edit is already done. */
async function editIgnoringUnchanged(edit: () => Promise<unknown>): Promise<void> {
  try {
    await edit();
  } catch (error) {
    if (!(error instanceof GrammyError && error.description.includes("message is not modified"))) throw error;
  }
}

/**
 * Replies to a Member's command, or to their answer to the add-book prompt (007). Sent as an
 * ephemeral message, it gets an ephemeral reply only the sender receives (003, 006); Telegram accepts
 * that reply only within 15 seconds, so it is sent in the request path. A normal command, or a
 * mention, gets a public reply.
 */
async function replyToCommand(ctx: ClubMessageContext, text: string, options: Parameters<Context["reply"]>[1] = {}): Promise<void> {
  const ephemeralId = ctx.msg.ephemeral_message_id;
  await ctx.reply(
    text,
    ephemeralId === undefined
      ? options
      : { ...options, reply_parameters: { ephemeral_message_id: ephemeralId }, ephemeral_message_parameters: { receiver_user_id: ctx.from.id } },
  );
}

/**
 * Edits the text of the tapped message: an ephemeral one for the tapper, its only viewer (its
 * message_id is 0, so only ephemeral_message_id identifies it); a public one as usual. An edit
 * that changes nothing is done.
 */
async function editTappedText(ctx: CallbackContext, text: string, options: Parameters<Context["editMessageText"]>[1] = {}): Promise<void> {
  const ephemeralId = ctx.msg?.ephemeral_message_id;
  await editIgnoringUnchanged(() =>
    ephemeralId === undefined
      ? ctx.editMessageText(text, options)
      : ctx.api.editEphemeralMessageText(ctx.chat.id, ctx.from.id, ephemeralId, text, options),
  );
}

/** Replaces the buttons of the tapped message, like editTappedText. */
async function editTappedKeyboard(ctx: CallbackContext, keyboard: InlineKeyboard): Promise<void> {
  const ephemeralId = ctx.msg?.ephemeral_message_id;
  await editIgnoringUnchanged(() =>
    ephemeralId === undefined
      ? ctx.editMessageReplyMarkup({ reply_markup: keyboard })
      : ctx.api.editEphemeralMessageReplyMarkup(ctx.chat.id, ctx.from.id, ephemeralId, { reply_markup: keyboard }),
  );
}

/**
 * Records how Telegram delivers an ephemeral message no handler took (requisites 007, Spike part
 * 2): whether it says what it replies to and who received it. Never logs the text.
 */
function logUnhandledEphemeral(msg: Message): void {
  if (msg.ephemeral_message_id === undefined) return;
  console.info("Unhandled ephemeral message", {
    ephemeral_message_id: msg.ephemeral_message_id,
    has_reply_to_message: msg.reply_to_message !== undefined,
    has_receiver_user: msg.receiver_user !== undefined,
  });
}

/** Posts the private-bot notice and leaves a group that isn't an authorized Club (004 US-003). Its data is kept. */
async function refuseGroup(ctx: Context): Promise<void> {
  await bestEffort("posting the notice", () => ctx.reply(PRIVATE_BOT_NOTICE));
  await bestEffort("leaving the group", () => ctx.leaveChat());
}

export function createBot(deps: BotDependencies): Bot {
  const { useCases } = deps;

  /** Runs after the webhook has answered (ctx.waitUntil): extract metadata, then edit the ack. */
  async function completeMetadata(api: Api, clubId: ClubId, book: Book, exchange: AddExchange): Promise<void> {
    const result = await useCases.fetchBookMetadata.execute({ clubId, bookId: book.id });
    const edit = (text: string, options: Parameters<Api["editMessageText"]>[3] = NO_PREVIEW) =>
      api.editMessageText(exchange.chatId, exchange.ackMessageId, text, options);
    switch (result.kind) {
      case "extracted": {
        const { title, author } = result.book;
        await edit(bookAdded(announcement(exchange.adder, result.book, title ?? bookLabel(result.book)), author), previewing(result.book.canonicalUrl));
        return;
      }
      case "already_in_club":
        await edit(bookAlreadyInClub(bookLabel(result.book)));
        return;
      case "failed": {
        const label = bookLabel(result.book);
        await edit(bookAddedWithoutDetails(announcement(exchange.adder, result.book, label)), previewing(result.book.canonicalUrl));
        // Ask the adder (a mention and selective force_reply) for the details, in reply to the
        // announcement: a private command has no message to reply to (007 US-002). Any Member may
        // answer (001 BR-006).
        const prompt = await api.sendMessage(exchange.chatId, detailsRequest(exchange.adder.id, memberOf(exchange.adder).displayName, label), {
          ...NO_PREVIEW,
          reply_parameters: { message_id: exchange.ackMessageId, allow_sending_without_reply: true },
          reply_markup: { force_reply: true, selective: true, input_field_placeholder: DETAILS_PLACEHOLDER },
        });
        await useCases.requestBookDetails.execute({ clubId, bookId: result.book.id, requestId: prompt.message_id });
        return;
      }
      case "gone":
        return;
    }
  }

  /**
   * Announces a new Book publicly, as a new message in the group: never a reply to a private
   * command or answer (007 US-002). Its details are read after the webhook has answered.
   */
  async function announceBook(ctx: ClubMessageContext, book: Book): Promise<void> {
    const ack = await ctx.reply(bookAddedFetchingDetails(announcement(ctx.from, book, bookLabel(book))), previewing(book.canonicalUrl));
    const exchange = { chatId: ack.chat.id, ackMessageId: ack.message_id, adder: ctx.from };
    deps.waitUntil(completeMetadata(ctx.api, clubOf(ctx), book, exchange));
  }

  async function addBook(ctx: ClubMessageContext, link: string): Promise<void> {
    const result = await useCases.addBook.execute({ clubId: clubOf(ctx), member: memberOf(ctx.from), link });
    switch (result.kind) {
      case "invalid_link":
        await replyToCommand(ctx, ADD_USAGE);
        return;
      case "already_in_club":
        await replyToCommand(ctx, bookAlreadyInClub(bookLabel(result.book)), HTML);
        return;
      case "added":
        await announceBook(ctx, result.book);
        return;
    }
  }

  /** A bare ephemeral /book_add asks privately for the Book's link (007 US-003). */
  async function askForLink(ctx: ClubMessageContext): Promise<void> {
    await useCases.openAddBookDialog.execute({ clubId: clubOf(ctx), memberId: toMemberId(ctx.from.id) });
    await replyToCommand(ctx, ADD_LINK_PROMPT, { reply_markup: cancelAddKeyboard() });
  }

  /** The requester's Books as buttons that remove them (001 US-006); private on the ephemeral path (006 US-001). */
  async function offerBooksToRemove(ctx: ClubMessageContext): Promise<void> {
    const books = await useCases.listBooksAddedBy.execute({ clubId: clubOf(ctx), memberId: toMemberId(ctx.from.id) });
    if (books.length === 0) {
      await replyToCommand(ctx, NOTHING_TO_REMOVE);
      return;
    }
    await replyToCommand(ctx, REMOVE_PROMPT, { reply_markup: removeKeyboard(books, ctx.from.id, 0) });
  }

  /**
   * The Shelf message for a page of all the Club's Books, or of those `addedBy` added, as text and
   * send/edit options (HTML without link previews, paging buttons). `viewer` is who asked: their
   * current Telegram name is used when they are the listed Member.
   */
  async function shelfFor(ctx: Context & { chat: { id: number } }, viewer: User, page: number, addedBy?: MemberId): Promise<ShelfMessage> {
    const shelf = await useCases.listShelfBooks.execute({ clubId: clubOf(ctx), page, addedBy });
    const adderName = shelf.addedBy?.id === viewer.id ? memberOf(viewer).displayName : (shelf.addedBy?.displayName ?? null);
    return shelfMessage(shelfReply({ shelf, adderName }));
  }

  /**
   * `/book_shelf` lists all the Club's Books; `/book_shelf mine` only the requester's (005 US-003).
   * Private on the ephemeral path (003 US-001).
   */
  async function showShelf(ctx: ClubMessageContext, args: string): Promise<void> {
    const mine = args.trim().toLowerCase() === "mine";
    const { text, options } = await shelfFor(ctx, ctx.from, 0, mine ? toMemberId(ctx.from.id) : undefined);
    await replyToCommand(ctx, text, options);
  }

  /** Replaces the tapped Shelf message, privately when it is ephemeral (003 US-001). */
  async function editShelf(ctx: CallbackContext, { text, options }: ShelfMessage): Promise<void> {
    await editTappedText(ctx, text, options);
    await ctx.answerCallbackQuery();
  }

  /**
   * A Reading status command (002) or /book_recommend (008): a keyboard of the Club's Books, newest
   * first. Private to the requester on the ephemeral path (006 US-002); shared, for any Member to
   * tap, on the public one.
   */
  async function offerClubBooks(ctx: ClubMessageContext, prompt: string, keyboard: (shelf: ShelfPage) => InlineKeyboard): Promise<void> {
    const shelf = await useCases.listShelfBooks.execute({ clubId: clubOf(ctx), page: 0 });
    if (shelf.total === 0) {
      await replyToCommand(ctx, NO_BOOKS_IN_CLUB);
      return;
    }
    await replyToCommand(ctx, prompt, { reply_markup: keyboard(shelf) });
  }

  /** Turns a page of a Club Book keyboard; says so when the Club has no Books left. */
  async function turnClubBooksPage(ctx: CallbackContext, page: number, keyboard: (shelf: ShelfPage) => InlineKeyboard): Promise<void> {
    const shelf = await useCases.listShelfBooks.execute({ clubId: clubOf(ctx), page });
    if (shelf.total === 0) await editTappedText(ctx, NO_BOOKS_IN_CLUB);
    else await editTappedKeyboard(ctx, keyboard(shelf));
    await ctx.answerCallbackQuery();
  }

  const offerBooksForStatus = (ctx: ClubMessageContext, status: ReadingStatus) =>
    offerClubBooks(ctx, readingPrompt(status), (shelf) => readingKeyboard(shelf, status));

  const bot = new Bot(deps.token, { botInfo: deps.botInfo });

  // Private chats expose no Club data (ADR 0004): every message gets the private-bot notice (004 FR-007).
  bot.chatType("private").on("message", (ctx) => ctx.reply(PRIVATE_CHAT_NOTICE));

  const clubs = bot.chatType(["group", "supergroup"]);

  // Sent by Telegram in the old group when it becomes a supergroup with a new chat id (FR-010).
  clubs.on("message:migrate_to_chat_id", (ctx) =>
    useCases.migrateClub.execute({ from: clubOf(ctx), to: toClubId(ctx.message.migrate_to_chat_id) }),
  );
  // Its counterpart in the new supergroup. Whichever arrives first moves the Club; the other is a no-op.
  clubs.on("message:migrate_from_chat_id", (ctx) =>
    useCases.migrateClub.execute({ from: toClubId(ctx.message.migrate_from_chat_id), to: clubOf(ctx) }),
  );

  // The bot's own membership (004): joining a group authorizes it only if a Bot operator added the
  // bot, otherwise the bot refuses the group; leaving or being removed revokes it. A promotion while
  // already in the group is no addition.
  clubs.on("my_chat_member", async (ctx) => {
    const change = ctx.myChatMember;
    if (!isInGroup(change.new_chat_member)) {
      await useCases.revokeClubAuthorization.execute({ clubId: clubOf(ctx) });
    } else if (!isInGroup(change.old_chat_member)) {
      const result = await useCases.authorizeClub.execute({ clubId: clubOf(ctx), addedBy: toMemberId(change.from.id) });
      if (result.kind === "not_operator") await refuseGroup(ctx);
    }
  });

  // Gate (004 US-003): everything the bot acts on below (commands, mentions, replies, button taps)
  // only runs in an authorized Club. The handlers above (migration, membership) run before it. Other
  // service messages, such as members joining, have no handler: they skip the lookup and can't race a
  // Bot operator's addition of the bot.
  clubs.on(["message:text", "callback_query"], async (ctx, next) => {
    const access = await useCases.checkClubAuthorization.execute({ clubId: clubOf(ctx) });
    if (access.kind === "authorized") return next();
    if (ctx.callbackQuery !== undefined) await bestEffort("answering the button", () => ctx.answerCallbackQuery());
    await refuseGroup(ctx);
  });

  // Only a private command can open a dialog, whose answers are private too (007 US-003). A bare
  // /book_add sent as a normal message gets the public usage message.
  clubs.command("book_add", (ctx) =>
    ctx.match.trim() === "" && ctx.msg.ephemeral_message_id !== undefined ? askForLink(ctx) : addBook(ctx, ctx.match),
  );

  clubs.command("book_remove", (ctx) => offerBooksToRemove(ctx));

  clubs.command("book_shelf", (ctx) => showShelf(ctx, ctx.match));

  clubs.command("book_want", (ctx) => offerBooksForStatus(ctx, "want_to_read"));
  clubs.command("book_reading", (ctx) => offerBooksForStatus(ctx, "reading"));
  clubs.command("book_done", (ctx) => offerBooksForStatus(ctx, "finished"));
  clubs.command("book_abandon", (ctx) => offerBooksForStatus(ctx, "abandoned"));

  clubs.command("book_recommend", (ctx) => offerClubBooks(ctx, RECOMMEND_PROMPT, recommendKeyboard));

  // Mention aliases (FR-011): "@bot add <url>", "@bot remove". Only when Telegram delivers them.
  clubs.on("message:text", async (ctx, next) => {
    const args = textAfterBotMention(ctx.msg.text, ctx.msg.entities ?? [], ctx.me);
    if (args === null) return next();
    const [action = "", ...rest] = args.split(/\s+/);
    switch (action.toLowerCase()) {
      case "add":
        return addBook(ctx, rest.join(" "));
      case "remove":
        return offerBooksToRemove(ctx);
      default:
        await ctx.reply(MENTION_HELP);
    }
  });

  // Answers to the add-book dialog (007 US-003): an ephemeral text from a Member with an open dialog
  // in this Club. Matched to that dialog, never to reply_to_message, which Telegram may omit. Mistakes
  // get private replies, sent within Telegram's 15 seconds; an added Book is announced publicly.
  clubs.on("message:text", async (ctx, next) => {
    if (ctx.msg.ephemeral_message_id === undefined) return next();
    const result = await useCases.answerAddBookDialog.execute({ clubId: clubOf(ctx), member: memberOf(ctx.from), text: ctx.msg.text });
    switch (result.kind) {
      case "no_dialog":
        return next();
      case "invalid_link":
        await replyToCommand(ctx, ADD_LINK_INVALID);
        return;
      case "already_in_club":
        await replyToCommand(ctx, bookAlreadyInClub(bookLabel(result.book)), HTML);
        return;
      case "added":
        await announceBook(ctx, result.book);
        return;
    }
  });

  // Cancel on the add-book prompt (007 US-004) closes the tapper's open dialog in this Club, if any,
  // and tells only them by editing the prompt without its button.
  clubs.callbackQuery(CANCEL_ADD_DATA, async (ctx) => {
    await useCases.cancelAddBookDialog.execute({ clubId: clubOf(ctx), memberId: toMemberId(ctx.from.id) });
    await editTappedText(ctx, ADD_CANCELLED);
    await ctx.answerCallbackQuery();
  });

  clubs.callbackQuery(REMOVE_PAGE_DATA, async (ctx) => {
    const ownerId = Number(ctx.match[1]);
    if (ctx.from.id !== ownerId) {
      await ctx.answerCallbackQuery({ text: NOT_YOUR_LIST, show_alert: true });
      return;
    }
    const books = await useCases.listBooksAddedBy.execute({ clubId: clubOf(ctx), memberId: toMemberId(ownerId) });
    await editTappedKeyboard(ctx, removeKeyboard(books, ownerId, Number(ctx.match[2])));
    await ctx.answerCallbackQuery();
  });

  // Any Member can turn the Shelf's pages (005 US-002); each tap reads the page afresh. A Member's
  // list keeps listing that Member's Books, whoever taps (005 BR-003).
  clubs.callbackQuery([SHELF_PAGE_DATA, SHELF_MEMBER_PAGE_DATA], async (ctx) => {
    const [, first = "", second] = ctx.match;
    const shelf =
      second === undefined
        ? await shelfFor(ctx, ctx.from, Number(first))
        : await shelfFor(ctx, ctx.from, Number(second), toMemberId(Number(first)));
    await editShelf(ctx, shelf);
  });

  // The "My books" toggle always means the tapper (005 US-004); "All books" is page 1 of all Books.
  clubs.callbackQuery(SHELF_MINE_DATA, async (ctx) => editShelf(ctx, await shelfFor(ctx, ctx.from, 0, toMemberId(ctx.from.id))));

  // The Reading now and History views (003): any Member can open and page them; each tap reads the
  // Club's Readings afresh.
  clubs.callbackQuery(SHELF_READINGS_DATA, async (ctx) => {
    const view = viewOfCode(ctx.match[1] ?? "");
    const page = await useCases.listShelfReadings.execute({ clubId: clubOf(ctx), view, page: Number(ctx.match[2]) });
    await editShelf(ctx, shelfMessage(shelfReadingsReply(page)));
  });

  // The Recommended view (010): any Member can open and page it; each tap reads the Club's
  // Recommendations afresh.
  clubs.callbackQuery(SHELF_RECOMMENDED_DATA, async (ctx) => {
    const page = await useCases.listShelfRecommendations.execute({ clubId: clubOf(ctx), page: Number(ctx.match[1]) });
    await editShelf(ctx, shelfMessage(shelfRecommendationsReply(page)));
  });

  // Whoever taps a Book sets their own status (002 BR-002) and the keyboard stays: for the others on a
  // shared public keyboard, for more taps on a private one (006 US-002). The confirmation is always
  // posted in the group, never as a reply to the private keyboard. Each page tap reads it afresh.
  clubs.callbackQuery(READING_STATUS_DATA, async (ctx) => {
    const result = await useCases.setReadingStatus.execute({
      clubId: clubOf(ctx),
      member: memberOf(ctx.from),
      bookId: ctx.match[2] ?? "",
      status: statusOfCode(ctx.match[1] ?? ""),
    });
    if (result.kind === "book_not_found") {
      await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
      return;
    }
    await ctx.reply(readingSet(memberOf(ctx.from).displayName, bookLabel(result.book), result.status), {
      ...HTML,
      reply_markup: clearStatusKeyboard(result.book.id),
    });
    await ctx.answerCallbackQuery();
  });

  // "Clear my status" on a confirmation clears the tapper's own status, whoever's confirmation it is
  // (002 US-003). Only the tapper is told, to keep the group quiet: the confirmation is an ephemeral
  // reply to the tap (006 US-003), sent within Telegram's 15 seconds before answering the tap.
  clubs.callbackQuery(CLEAR_READING_DATA, async (ctx) => {
    const result = await useCases.clearReadingStatus.execute({ clubId: clubOf(ctx), memberId: toMemberId(ctx.from.id), bookId: ctx.match[1] ?? "" });
    switch (result.kind) {
      case "cleared":
        await ctx.reply(readingCleared(bookLabel(result.book)), {
          ...HTML,
          ephemeral_message_parameters: { callback_query_id: ctx.callbackQuery.id },
        });
        await ctx.answerCallbackQuery();
        return;
      case "no_reading":
        await ctx.answerCallbackQuery({ text: noReadingToClear(bookLabel(result.book)) });
        return;
      case "book_not_found":
        await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
        return;
    }
  });

  clubs.callbackQuery(READING_PAGE_DATA, async (ctx) => {
    const status = statusOfCode(ctx.match[1] ?? "");
    await turnClubBooksPage(ctx, Number(ctx.match[2]), (shelf) => readingKeyboard(shelf, status));
  });

  clubs.callbackQuery(RECOMMEND_PAGE_DATA, (ctx) => turnClubBooksPage(ctx, Number(ctx.match[1]), recommendKeyboard));

  // Picking a Book to recommend turns the keyboard into a star picker for it (008 FR-002).
  clubs.callbackQuery(RECOMMEND_BOOK_DATA, async (ctx) => {
    const result = await useCases.pickBookToRecommend.execute({ clubId: clubOf(ctx), bookId: ctx.match[1] ?? "" });
    if (result.kind === "book_not_found") {
      await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
      return;
    }
    await editTappedText(ctx, ratingPrompt(bookLabel(result.book)), { ...HTML, reply_markup: ratingKeyboard(result.book.id) });
    await ctx.answerCallbackQuery();
  });

  // Picking the stars saves the tapper's Recommendation (008 BR-003). A first one is announced in the
  // group (FR-003); a changed Rating is told only to the tapper (FR-004). A private picker is edited
  // into the confirmation so it can't be tapped again by mistake; a shared public one stays for the
  // others, and its tapper gets an ephemeral reply to the tap instead.
  clubs.callbackQuery(RATE_BOOK_DATA, async (ctx) => {
    const result = await useCases.recommendBook.execute({
      clubId: clubOf(ctx),
      member: memberOf(ctx.from),
      bookId: ctx.match[1] ?? "",
      rating: ratingOfCode(ctx.match[2] ?? ""),
    });
    if (result.kind === "book_not_found") {
      await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
      return;
    }
    const { book, rating } = result;
    const isPrivate = ctx.msg?.ephemeral_message_id !== undefined;
    if (result.kind === "recommended") {
      if (isPrivate) await editTappedText(ctx, recommendationSaved(bookLabel(book), rating), HTML);
      const name = book.title ?? bookLabel(book);
      const author = book.title === null ? null : book.author;
      await ctx.reply(recommendationAnnounced({ member: memberOf(ctx.from).displayName, url: book.canonicalUrl, name, author }, rating), {
        ...previewing(book.canonicalUrl),
        reply_markup: withdrawKeyboard(ctx.from.id, book.id),
      });
    } else if (isPrivate) {
      await editTappedText(ctx, ratingChanged(bookLabel(book), rating), HTML);
    } else {
      await ctx.reply(ratingChanged(bookLabel(book), rating), { ...HTML, ephemeral_message_parameters: { callback_query_id: ctx.callbackQuery.id } });
    }
    await ctx.answerCallbackQuery();
  });

  // Withdraw on an announcement deletes the Recommendation it names, only for that recommender
  // (008 US-002, BR-003). Only the tapper is told, as an ephemeral reply to the tap like "Clear my
  // status" (006 US-003); the announcement stays in the chat (RISK-002).
  clubs.callbackQuery(WITHDRAW_RECOMMENDATION_DATA, async (ctx) => {
    const result = await useCases.withdrawRecommendation.execute({
      clubId: clubOf(ctx),
      memberId: toMemberId(ctx.from.id),
      recommenderId: toMemberId(Number(ctx.match[1])),
      bookId: ctx.match[2] ?? "",
    });
    switch (result.kind) {
      case "withdrawn":
        await ctx.reply(recommendationWithdrawn(bookLabel(result.book)), {
          ...HTML,
          ephemeral_message_parameters: { callback_query_id: ctx.callbackQuery.id },
        });
        await ctx.answerCallbackQuery();
        return;
      case "not_recommender":
        await ctx.answerCallbackQuery({ text: ONLY_RECOMMENDER_CAN_WITHDRAW, show_alert: true });
        return;
      case "nothing_to_withdraw":
        await ctx.answerCallbackQuery({ text: nothingToWithdraw(bookLabel(result.book)) });
        return;
      case "book_not_found":
        await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
        return;
    }
  });

  clubs.callbackQuery(REMOVE_BOOK_DATA, async (ctx) => {
    const result = await useCases.removeBook.execute({
      clubId: clubOf(ctx),
      bookId: ctx.match[1] ?? "",
      memberId: toMemberId(ctx.from.id),
    });
    switch (result.kind) {
      case "removed":
        // On a private list (006 US-001) only the remover is told: the group gets no notice.
        await editTappedText(ctx, bookRemoved(bookLabel(result.book)), HTML);
        await ctx.answerCallbackQuery();
        return;
      case "not_adder":
        await ctx.answerCallbackQuery({ text: ONLY_ADDER_CAN_REMOVE, show_alert: true });
        return;
      case "not_found":
        await ctx.answerCallbackQuery({ text: BOOK_NO_LONGER_EXISTS });
        return;
    }
  });

  // Replies to the bot's own messages: with privacy mode on, these are the only plain messages we get.
  clubs.on("message:text", async (ctx) => {
    const repliedTo = ctx.msg.reply_to_message;
    if (repliedTo?.from?.id !== ctx.me.id) {
      logUnhandledEphemeral(ctx.msg);
      return;
    }

    const result = await useCases.completeBookMetadata.execute({
      clubId: clubOf(ctx),
      requestId: repliedTo.message_id,
      text: ctx.msg.text,
    });
    switch (result.kind) {
      case "completed":
        await ctx.reply(bookDetailsSaved(result.book.title ?? bookLabel(result.book), result.book.author), HTML);
        return;
      case "invalid":
        await ctx.reply(DETAILS_HINT, HTML);
        return;
      case "not_a_request":
      case "already_completed":
        return; // EDGE-004: any Member's reply counts, but only until the Book has a title.
    }
  });

  return bot;
}
