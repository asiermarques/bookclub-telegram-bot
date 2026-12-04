import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Update } from "grammy/types";
import { ALICE, BOB, botMembershipUpdate, messageUpdate } from "../support/telegram.ts";
import { booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

// The Worker test env configures ALICE as the only Bot operator (vitest.config.ts).
const BOT_ID = 123456;

async function authorizationOf(chatId: number) {
  return env.DB.prepare("SELECT chat_id, authorized_by FROM club_authorizations WHERE chat_id = ?")
    .bind(chatId)
    .first<{ chat_id: number; authorized_by: number }>();
}

describe("Club authorization through the Worker (004 US-001)", () => {
  it("authorizes a group when a Bot operator adds the bot, once even if Telegram retries", async () => {
    stubTelegramApi();
    const added = botMembershipUpdate({ chatId: -401, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" });

    expect((await sendUpdate(added)).status).toBe(200);
    expect((await sendUpdate(added)).status).toBe(200);

    expect(await authorizationOf(-401)).toEqual({ chat_id: -401, authorized_by: ALICE.id });
  });

  it("does not authorize a group when someone who isn't a Bot operator adds the bot", async () => {
    stubTelegramApi();
    await sendUpdate(botMembershipUpdate({ chatId: -402, from: BOB, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));
    expect(await authorizationOf(-402)).toBeNull();
  });

  it("revokes the authorization when the bot is removed, and keeps the Club's Books", async () => {
    stubTelegramApi();
    await sendUpdate(botMembershipUpdate({ chatId: -403, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));
    await sendUpdate(messageUpdate({ chatId: -403, from: BOB, text: "/book_add https://example.com/books/1" }));

    await sendUpdate(botMembershipUpdate({ chatId: -403, from: BOB, botId: BOT_ID, oldStatus: "member", newStatus: "kicked" }));

    expect(await authorizationOf(-403)).toBeNull();
    expect(await booksOf(-403)).toHaveLength(1);
  });
});

describe("Club authorization across supergroup migration through the Worker (004 US-002)", () => {
  function migratedTo(fromChatId: number, toChatId: number): Update {
    return {
      update_id: 9500 + Math.abs(fromChatId),
      message: { message_id: 1, date: 0, chat: { id: fromChatId, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: toChatId },
    } as Update;
  }

  function migratedFrom(fromChatId: number, toChatId: number): Update {
    return {
      update_id: 9600 + Math.abs(fromChatId),
      message: { message_id: 1, date: 0, chat: { id: toChatId, type: "supergroup", title: "Club" }, from: ALICE, migrate_from_chat_id: fromChatId },
    } as Update;
  }

  it("moves the authorization to the supergroup, idempotently", async () => {
    stubTelegramApi();
    await sendUpdate(botMembershipUpdate({ chatId: -404, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));

    await sendUpdate(migratedTo(-404, -1000000000404));
    await sendUpdate(migratedTo(-404, -1000000000404));

    expect(await authorizationOf(-404)).toBeNull();
    expect(await authorizationOf(-1000000000404)).toEqual({ chat_id: -1000000000404, authorized_by: ALICE.id });
  });

  it("moves the Club when the supergroup's migrate_from_chat_id arrives first", async () => {
    stubTelegramApi();
    await sendUpdate(botMembershipUpdate({ chatId: -405, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));
    await sendUpdate(messageUpdate({ chatId: -405, from: ALICE, chatType: "group", text: "/book_add https://example.com/books/1" }));

    await sendUpdate(migratedFrom(-405, -1000000000405));
    await sendUpdate(migratedTo(-405, -1000000000405));

    expect(await authorizationOf(-1000000000405)).not.toBeNull();
    expect(await booksOf(-1000000000405)).toHaveLength(1);
    expect(await booksOf(-405)).toEqual([]);
  });

  it("does not authorize the supergroup of a group that wasn't authorized", async () => {
    stubTelegramApi();
    await sendUpdate(migratedTo(-406, -1000000000406));
    expect(await authorizationOf(-1000000000406)).toBeNull();
  });
});
