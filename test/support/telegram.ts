import type { Bot } from "grammy";
import type { Message, MessageEntity, Update, User, BotFullInfo } from "grammy/types";

export const TEST_BOT_INFO: BotFullInfo = {
  id: 999,
  is_bot: true,
  first_name: "Book Club",
  username: "book_club_test_bot",
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  supports_guest_queries: false,
  needs_inline_query_location: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

export const ALICE: User = { id: 101, is_bot: false, first_name: "Alice", username: "alice" };
export const BOB: User = { id: 202, is_bot: false, first_name: "Bob" };

export const CLUB_A = -1001;
export const CLUB_B = -1002;

export interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

/**
 * Records every outgoing Bot API call and answers with plausible fake results.
 * Methods in `failing` are recorded and then answered with a Telegram error (403).
 */
export function recordApiCalls(bot: Bot, failing: ReadonlySet<string> = new Set()): ApiCall[] {
  const calls: ApiCall[] = [];
  let nextMessageId = 5000;
  bot.api.config.use(async (_prev, method, payload) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    calls.push({ method, payload: p });
    if (failing.has(method)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { ok: false, error_code: 403, description: "Forbidden: not enough rights" } as any;
    }
    let result: unknown = true;
    if (method === "sendMessage") {
      result = {
        message_id: nextMessageId++,
        date: 0,
        chat: { id: p.chat_id, type: "supergroup", title: "Club" },
        from: TEST_BOT_INFO,
        text: p.text,
      };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { ok: true, result } as any;
  });
  return calls;
}

let nextUpdateId = 1;
let nextIncomingMessageId = 1;

function commandEntities(text: string): MessageEntity[] {
  const match = /^\/\S+/.exec(text);
  return match ? [{ type: "bot_command", offset: 0, length: match[0].length }] : [];
}

export interface MessageOptions {
  chatId: number;
  from: User;
  text: string;
  entities?: MessageEntity[];
  replyTo?: Pick<Message, "message_id" | "from">;
  chatType?: "group" | "supergroup" | "private";
  /** Sent as an ephemeral command: seen only by the sender and the bot (message_id 0). */
  ephemeral?: boolean;
}

export function messageUpdate(options: MessageOptions): Update {
  const chatType = options.chatType ?? "supergroup";
  const chat =
    chatType === "private"
      ? { id: options.from.id, type: "private" as const, first_name: options.from.first_name }
      : { id: options.chatId, type: chatType, title: "Club" };
  const id = nextIncomingMessageId++;
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: options.ephemeral ? 0 : id,
      ...(options.ephemeral ? { ephemeral_message_id: id } : {}),
      date: 0,
      chat,
      from: options.from,
      text: options.text,
      entities: options.entities ?? commandEntities(options.text),
      ...(options.replyTo
        ? { reply_to_message: { ...options.replyTo, date: 0, chat, text: "" } }
        : {}),
    },
  } as Update;
}

export function privateMessageUpdate(from: User, text: string): Update {
  return messageUpdate({ chatId: from.id, from, text, chatType: "private" });
}

export function callbackQueryUpdate(options: {
  chatId: number;
  from: User;
  data: string;
  messageId?: number;
  /** The button is on an ephemeral message shown only to the tapper (message_id 0). */
  ephemeralMessageId?: number;
}): Update {
  const ephemeral = options.ephemeralMessageId === undefined ? {} : { ephemeral_message_id: options.ephemeralMessageId, receiver_user: options.from };
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: `cbq-${nextUpdateId}`,
      from: options.from,
      chat_instance: "instance",
      data: options.data,
      message: {
        message_id: options.ephemeralMessageId === undefined ? (options.messageId ?? 4000) : 0,
        ...ephemeral,
        date: 0,
        chat: { id: options.chatId, type: "supergroup", title: "Club" },
        from: TEST_BOT_INFO,
        text: "keyboard",
      },
    },
  } as Update;
}

type BotMemberStatus = "member" | "administrator" | "left" | "kicked";

/** A `my_chat_member` update: `from` changed the bot's status in the group. */
export function botMembershipUpdate(options: {
  chatId: number;
  from: User;
  oldStatus: BotMemberStatus;
  newStatus: BotMemberStatus;
  botId?: number;
  chatType?: "group" | "supergroup";
}): Update {
  const bot: User = { ...TEST_BOT_INFO, id: options.botId ?? TEST_BOT_INFO.id };
  const member = (status: BotMemberStatus) =>
    status === "administrator"
      ? { status, user: bot, can_be_edited: false, is_anonymous: false, can_manage_chat: true }
      : status === "kicked"
        ? { status, user: bot, until_date: 0 }
        : { status, user: bot };
  return {
    update_id: nextUpdateId++,
    my_chat_member: {
      chat: { id: options.chatId, type: options.chatType ?? "supergroup", title: "Club" },
      from: options.from,
      date: 0,
      old_chat_member: member(options.oldStatus),
      new_chat_member: member(options.newStatus),
    },
  } as Update;
}

export function callsOf(calls: ApiCall[], method: string): ApiCall[] {
  return calls.filter((call) => call.method === method);
}

export function lastText(calls: ApiCall[]): string {
  const texted = calls.filter((call) => typeof call.payload.text === "string");
  return String(texted.at(-1)?.payload.text ?? "");
}
