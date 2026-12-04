import { env } from "cloudflare:workers";
import type { Update } from "grammy/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

type Keyboard = { text: string; callback_data: string }[][];

async function readingsOf(chatId: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT user_id, book_id, status FROM readings WHERE chat_id = ? ORDER BY user_id, book_id")
    .bind(chatId)
    .all<{ user_id: number; book_id: string; status: string }>();
  return results.map((row) => `${row.user_id}:${row.book_id}:${row.status}`);
}

describe("Reading status through the Worker (002)", () => {
  it("sets the status of each Member who taps a /book_reading keyboard, and removing the Book removes them", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-801);
    await sendUpdate(messageUpdate({ chatId: -801, from: ALICE, text: "/book_add https://example.com/x" }));
    await sendUpdate(messageUpdate({ chatId: -801, from: BOB, text: "/book_add https://example.com/y" }));
    const [x, y] = await booksOf(-801);

    await sendUpdate(messageUpdate({ chatId: -801, from: BOB, text: "/book_reading" }));
    const keyboard = (telegram.at(-1)?.payload.reply_markup as { inline_keyboard: Keyboard }).inline_keyboard;
    expect(keyboard.flat().map((button) => button.callback_data)).toEqual([`rd:r:${y?.id}`, `rd:r:${x?.id}`]);

    await sendUpdate(callbackQueryUpdate({ chatId: -801, from: ALICE, data: `rd:r:${x?.id}` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -801, from: BOB, data: `rd:r:${x?.id}` }));
    expect(await readingsOf(-801)).toEqual([`${ALICE.id}:${x?.id}:reading`, `${BOB.id}:${x?.id}:reading`]);
    expect(String(telegram.filter((call) => call.method === "sendMessage").at(-1)?.payload.text)).toContain("Bob is reading");

    await sendUpdate(callbackQueryUpdate({ chatId: -801, from: ALICE, data: `rm:${x?.id}` }));
    expect(await readingsOf(-801)).toEqual([]);
  });

  it("keeps the Club's Readings across a supergroup upgrade", async () => {
    stubTelegramApi();
    await authorizeClub(-802);
    await sendUpdate(messageUpdate({ chatId: -802, from: ALICE, text: "/book_add https://example.com/x" }));
    const [x] = await booksOf(-802);
    await sendUpdate(callbackQueryUpdate({ chatId: -802, from: BOB, data: `rd:r:${x?.id}` }));

    await sendUpdate({
      update_id: 9802,
      message: { message_id: 1, date: 0, chat: { id: -802, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: -1000000000802 },
    } as Update);

    expect(await readingsOf(-802)).toEqual([]);
    expect(await readingsOf(-1000000000802)).toEqual([`${BOB.id}:${x?.id}:reading`]);
  });

  it("replaces a Member's status when they pick the same Book with /book_done (US-002)", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-803);
    await sendUpdate(messageUpdate({ chatId: -803, from: ALICE, text: "/book_add https://example.com/x" }));
    const [x] = await booksOf(-803);
    await sendUpdate(callbackQueryUpdate({ chatId: -803, from: BOB, data: `rd:r:${x?.id}` }));

    await sendUpdate(messageUpdate({ chatId: -803, from: BOB, text: "/book_done" }));
    const keyboard = (telegram.at(-1)?.payload.reply_markup as { inline_keyboard: Keyboard }).inline_keyboard;
    await sendUpdate(callbackQueryUpdate({ chatId: -803, from: BOB, data: keyboard.flat()[0]!.callback_data }));

    expect(await readingsOf(-803)).toEqual([`${BOB.id}:${x?.id}:finished`]);
  });

  it("clears a Member's status from the button on the confirmation, confirming only to them (US-003, 006 US-003)", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-804);
    await sendUpdate(messageUpdate({ chatId: -804, from: ALICE, text: "/book_add https://example.com/x" }));
    const [x] = await booksOf(-804);
    await sendUpdate(callbackQueryUpdate({ chatId: -804, from: ALICE, data: `rd:r:${x?.id}` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -804, from: BOB, data: `rd:w:${x?.id}` }));
    const confirmation = telegram.filter((call) => call.method === "sendMessage").at(-1);
    const clear = (confirmation?.payload.reply_markup as { inline_keyboard: Keyboard }).inline_keyboard.flat()[0]!;
    expect(clear).toEqual({ text: "Clear my status", callback_data: `rdc:${x?.id}` });

    const tap = callbackQueryUpdate({ chatId: -804, from: BOB, data: clear.callback_data });
    await sendUpdate(tap);

    expect(await readingsOf(-804)).toEqual([`${ALICE.id}:${x?.id}:reading`]);
    const cleared = telegram.filter((call) => call.method === "sendMessage").at(-1);
    expect(String(cleared?.payload.text)).toContain("You cleared your status");
    expect(cleared?.payload.ephemeral_message_parameters).toEqual({ callback_query_id: tap.callback_query?.id });
  });
});

describe("private status keyboards through the Worker (006 US-002)", () => {
  it("opens a private keyboard, announces each status publicly and never touches the keyboard", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-811);
    for (let n = 1; n <= 11; n++) await sendUpdate(messageUpdate({ chatId: -811, from: ALICE, text: `/book_add https://example.com/s/${n}` }));
    telegram.length = 0;

    const command = messageUpdate({ chatId: -811, from: BOB, text: "/book_reading", ephemeral: true });
    await sendUpdate(command);
    expect(telegram[0]?.payload).toMatchObject({
      chat_id: -811,
      reply_parameters: { ephemeral_message_id: command.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: BOB.id },
    });
    const [first, second] = (telegram[0]?.payload.reply_markup as { inline_keyboard: Keyboard }).inline_keyboard.flat();

    await sendUpdate(callbackQueryUpdate({ chatId: -811, from: BOB, data: first!.callback_data, ephemeralMessageId: 5 }));
    await sendUpdate(callbackQueryUpdate({ chatId: -811, from: BOB, data: second!.callback_data, ephemeralMessageId: 5 }));
    await sendUpdate(callbackQueryUpdate({ chatId: -811, from: BOB, data: "rdp:r:1", ephemeralMessageId: 5 }));

    expect(await readingsOf(-811)).toHaveLength(2);
    const announcements = telegram.filter((call) => call.method === "sendMessage").slice(1);
    expect(announcements.map((call) => call.payload.chat_id)).toEqual([-811, -811]);
    expect(announcements.every((call) => String(call.payload.text).includes("Bob is reading"))).toBe(true);
    expect(announcements.every((call) => call.payload.ephemeral_message_parameters === undefined)).toBe(true);
    expect(telegram.filter((call) => call.method.startsWith("edit")).map((call) => call.method)).toEqual(["editEphemeralMessageReplyMarkup"]);
  });
});
