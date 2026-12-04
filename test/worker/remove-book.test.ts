import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

type Keyboard = { text: string; callback_data: string }[][];

describe("/book_remove through the Worker (US-006)", () => {
  it("offers only the requester's Books and removes one only on the adder's tap", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-601);
    await sendUpdate(messageUpdate({ chatId: -601, from: ALICE, text: "/book_add https://example.com/x" }));
    await sendUpdate(messageUpdate({ chatId: -601, from: BOB, text: "/book_add https://example.com/y" }));
    const [bookX] = (await booksOf(-601)).filter((book) => book.canonical_url === "https://example.com/x");

    await sendUpdate(messageUpdate({ chatId: -601, from: ALICE, text: "/book_remove" }));
    const keyboard = (telegram.at(-1)?.payload.reply_markup as { inline_keyboard: Keyboard }).inline_keyboard;
    expect(keyboard.flat().map((button) => button.callback_data)).toEqual([`rm:${bookX?.id}`]);

    await sendUpdate(callbackQueryUpdate({ chatId: -601, from: BOB, data: `rm:${bookX?.id}` }));
    expect(await booksOf(-601)).toHaveLength(2);

    await sendUpdate(callbackQueryUpdate({ chatId: -601, from: ALICE, data: `rm:${bookX?.id}` }));
    expect((await booksOf(-601)).map((book) => book.canonical_url)).toEqual(["https://example.com/y"]);
  });
});
