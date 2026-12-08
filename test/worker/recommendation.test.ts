import { env } from "cloudflare:workers";
import type { Update } from "grammy/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

type Keyboard = { text: string; callback_data: string }[][];

const keyboardOf = (payload: Record<string, unknown> | undefined): Keyboard =>
  ((payload?.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

async function recommendationsOf(chatId: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT user_id, book_id, rating FROM recommendations WHERE chat_id = ? ORDER BY user_id, book_id")
    .bind(chatId)
    .all<{ user_id: number; book_id: string; rating: number }>();
  return results.map((row) => `${row.user_id}:${row.book_id}:${row.rating}`);
}

describe("Recommendations through the Worker (008 US-001)", () => {
  it("recommends a Book privately, announces it once, then changes its Rating silently", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-901);
    await sendUpdate(messageUpdate({ chatId: -901, from: BOB, text: "/book_add https://example.com/dune" }));
    const [dune] = await booksOf(-901);
    telegram.length = 0;

    const command = messageUpdate({ chatId: -901, from: ALICE, text: "/book_recommend", ephemeral: true });
    await sendUpdate(command);
    expect(telegram[0]?.payload).toMatchObject({ ephemeral_message_parameters: { receiver_user_id: ALICE.id } });
    const pick = keyboardOf(telegram[0]?.payload).flat()[0]!;
    expect(pick.callback_data).toBe(`rc:${dune?.id}`);

    await sendUpdate(callbackQueryUpdate({ chatId: -901, from: ALICE, data: pick.callback_data, ephemeralMessageId: 9 }));
    const picker = telegram.find((call) => call.method === "editEphemeralMessageText");
    const fourStars = keyboardOf(picker?.payload).flat().find((button) => button.text === "★★★★☆")!;

    const tap = callbackQueryUpdate({ chatId: -901, from: ALICE, data: fourStars.callback_data, ephemeralMessageId: 9 });
    await sendUpdate(tap);
    await sendUpdate(tap);
    expect(await recommendationsOf(-901)).toEqual([`${ALICE.id}:${dune?.id}:4`]);
    const announcements = () => telegram.filter((call) => call.method === "sendMessage" && String(call.payload.text).includes("recommends"));
    expect(announcements()).toHaveLength(1);
    expect(announcements()[0]?.payload).toMatchObject({ chat_id: -901, text: expect.stringContaining("Alice recommends") });

    await sendUpdate(callbackQueryUpdate({ chatId: -901, from: ALICE, data: `rcs:${dune?.id}:2`, ephemeralMessageId: 10 }));
    expect(await recommendationsOf(-901)).toEqual([`${ALICE.id}:${dune?.id}:2`]);
    expect(announcements()).toHaveLength(1);
    expect(String(telegram.at(-2)?.payload.text)).toContain("You changed your rating");
  });

  it("removes a Book's Recommendations with the Book, and keeps them across a supergroup upgrade", async () => {
    stubTelegramApi();
    await authorizeClub(-902);
    await sendUpdate(messageUpdate({ chatId: -902, from: ALICE, text: "/book_add https://example.com/x" }));
    await sendUpdate(messageUpdate({ chatId: -902, from: ALICE, text: "/book_add https://example.com/y" }));
    const [x, y] = await booksOf(-902);
    await sendUpdate(callbackQueryUpdate({ chatId: -902, from: BOB, data: `rcs:${x?.id}:5` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -902, from: BOB, data: `rcs:${y?.id}:3` }));

    await sendUpdate(callbackQueryUpdate({ chatId: -902, from: ALICE, data: `rm:${x?.id}` }));
    expect(await recommendationsOf(-902)).toEqual([`${BOB.id}:${y?.id}:3`]);

    await sendUpdate({
      update_id: 9902,
      message: { message_id: 1, date: 0, chat: { id: -902, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: -1000000000902 },
    } as Update);
    expect(await recommendationsOf(-902)).toEqual([]);
    expect(await recommendationsOf(-1000000000902)).toEqual([`${BOB.id}:${y?.id}:3`]);
  });
});

describe("Withdrawing a Recommendation through the Worker (008 US-002)", () => {
  it("lets only the recommender withdraw from the announcement, privately, and a new Recommendation is announced again", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-903);
    await sendUpdate(messageUpdate({ chatId: -903, from: BOB, text: "/book_add https://example.com/dune" }));
    const [dune] = await booksOf(-903);
    await sendUpdate(callbackQueryUpdate({ chatId: -903, from: ALICE, data: `rcs:${dune?.id}:4`, ephemeralMessageId: 11 }));
    const announcement = telegram.filter((call) => call.method === "sendMessage").at(-1);
    const withdraw = keyboardOf(announcement?.payload).flat()[0]!;
    expect(withdraw).toEqual({ text: "Withdraw", callback_data: `rcw:${ALICE.id}:${dune?.id}` });

    await sendUpdate(callbackQueryUpdate({ chatId: -903, from: BOB, data: withdraw.callback_data }));
    expect(await recommendationsOf(-903)).toEqual([`${ALICE.id}:${dune?.id}:4`]);

    const tap = callbackQueryUpdate({ chatId: -903, from: ALICE, data: withdraw.callback_data });
    await sendUpdate(tap);
    expect(await recommendationsOf(-903)).toEqual([]);
    const withdrawn = telegram.filter((call) => call.method === "sendMessage").at(-1);
    expect(String(withdrawn?.payload.text)).toContain("You withdrew your recommendation");
    expect(withdrawn?.payload.ephemeral_message_parameters).toEqual({ callback_query_id: tap.callback_query?.id });

    telegram.length = 0;
    await sendUpdate(callbackQueryUpdate({ chatId: -903, from: ALICE, data: `rcs:${dune?.id}:5`, ephemeralMessageId: 12 }));
    expect(telegram.filter((call) => call.method === "sendMessage").map((call) => String(call.payload.text))).toEqual([expect.stringContaining("Alice recommends")]);
  });
});
