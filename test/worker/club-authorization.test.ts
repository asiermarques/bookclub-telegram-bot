import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Update } from "grammy/types";
import { ALICE, BOB, botMembershipUpdate, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, BOT_ID, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

// The Worker test env configures ALICE as the only Bot operator (vitest.config.ts).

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

  it("moves the Club when the supergroup's migrate_from_chat_id arrives first, without leaving it", async () => {
    const telegram = stubTelegramApi();
    await sendUpdate(botMembershipUpdate({ chatId: -405, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));
    await sendUpdate(messageUpdate({ chatId: -405, from: ALICE, chatType: "group", text: "/book_add https://example.com/books/1" }));

    await sendUpdate(migratedFrom(-405, -1000000000405));
    await sendUpdate(migratedTo(-405, -1000000000405));

    expect(await authorizationOf(-1000000000405)).not.toBeNull();
    expect(await booksOf(-1000000000405)).toHaveLength(1);
    expect(await booksOf(-405)).toEqual([]);
    expect(telegram.filter((call) => call.method === "leaveChat")).toEqual([]);
  });

  it("does not authorize the supergroup of a group that wasn't authorized", async () => {
    stubTelegramApi();
    await sendUpdate(migratedTo(-406, -1000000000406));
    expect(await authorizationOf(-1000000000406)).toBeNull();
  });
});

describe("Refusing unauthorized groups through the Worker (004 US-003)", () => {
  const methods = (calls: { method: string }[]) => calls.map((call) => call.method);
  const added = (chatId: number, from: typeof ALICE) =>
    botMembershipUpdate({ chatId, from, botId: BOT_ID, oldStatus: "left", newStatus: "member" });

  it("posts the private-bot notice and leaves when someone who isn't a Bot operator adds the bot", async () => {
    const telegram = stubTelegramApi();
    expect((await sendUpdate(added(-411, BOB))).status).toBe(200);

    expect(methods(telegram)).toEqual(["sendMessage", "leaveChat"]);
    expect(telegram[0]?.payload).toMatchObject({ chat_id: -411, text: expect.stringContaining("private") });
    expect(telegram[1]?.payload).toMatchObject({ chat_id: -411 });
    expect(await authorizationOf(-411)).toBeNull();
  });

  it("refuses /book_add in a group that isn't authorized: no Book, notice, leave", async () => {
    const telegram = stubTelegramApi();
    expect((await sendUpdate(messageUpdate({ chatId: -412, from: ALICE, text: "/book_add https://example.com/book" }))).status).toBe(200);

    expect(await booksOf(-412)).toEqual([]);
    expect(methods(telegram)).toEqual(["sendMessage", "leaveChat"]);
  });

  it("answers an old button in a group that isn't authorized, runs nothing, leaves and keeps the group's data", async () => {
    const telegram = stubTelegramApi();
    await env.DB.prepare("INSERT INTO books (chat_id, id, canonical_url, added_by, added_at) VALUES (?, ?, ?, ?, ?)")
      .bind(-413, "old", "https://example.com/old", BOB.id, "2026-01-01T00:00:00.000Z")
      .run();

    await sendUpdate(callbackQueryUpdate({ chatId: -413, from: BOB, data: "rm:old" }));

    expect(methods(telegram)).toEqual(["answerCallbackQuery", "sendMessage", "leaveChat"]);
    expect(await booksOf(-413)).toHaveLength(1);
  });

  it("still leaves, and answers 200, when it can't post the notice or leave", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const telegram = stubTelegramApi(undefined, { failing: ["sendMessage", "leaveChat"] });
    const response = await sendUpdate(messageUpdate({ chatId: -414, from: BOB, text: "/book_remove" }));

    expect(response.status).toBe(200);
    expect(methods(telegram)).toEqual(["sendMessage", "leaveChat"]);
  });

  it("refuses a non-operator re-adding the bot to a Club it was removed from", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-415);
    await sendUpdate(botMembershipUpdate({ chatId: -415, from: BOB, botId: BOT_ID, oldStatus: "member", newStatus: "kicked" }));

    await sendUpdate(added(-415, BOB));

    expect(methods(telegram)).toEqual(["sendMessage", "leaveChat"]);
    expect(await authorizationOf(-415)).toBeNull();
  });

  it("keeps a Club's earlier Books when a Bot operator adds the bot back", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-416);
    await sendUpdate(messageUpdate({ chatId: -416, from: BOB, text: "/book_add https://example.com/books/1" }));
    await sendUpdate(botMembershipUpdate({ chatId: -416, from: BOB, botId: BOT_ID, oldStatus: "member", newStatus: "left" }));

    await authorizeClub(-416);
    await sendUpdate(messageUpdate({ chatId: -416, from: BOB, text: "/book_add https://example.com/books/1" }));

    expect(await booksOf(-416)).toHaveLength(1);
    expect(String(telegram.at(-1)?.payload.text)).toContain("already in the club");
    expect(methods(telegram)).not.toContain("leaveChat");
  });
});
