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

describe("private removal through the Worker (006 US-001)", () => {
  it("lists, pages and removes privately, posting nothing in the group", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-611);
    for (let n = 1; n <= 9; n++) await sendUpdate(messageUpdate({ chatId: -611, from: ALICE, text: `/book_add https://example.com/r/${n}` }));
    const [first] = (await booksOf(-611)).filter((book) => book.canonical_url === "https://example.com/r/1");
    await sendUpdate(callbackQueryUpdate({ chatId: -611, from: BOB, data: `rd:r:${first?.id}` }));
    telegram.length = 0;

    const command = messageUpdate({ chatId: -611, from: ALICE, text: "/book_remove", ephemeral: true });
    await sendUpdate(command);
    expect(telegram.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(telegram[0]?.payload).toMatchObject({
      chat_id: -611,
      reply_parameters: { ephemeral_message_id: command.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: ALICE.id },
    });

    await sendUpdate(callbackQueryUpdate({ chatId: -611, from: ALICE, data: `rmp:${ALICE.id}:1`, ephemeralMessageId: 4 }));
    await sendUpdate(callbackQueryUpdate({ chatId: -611, from: ALICE, data: `rm:${first?.id}`, ephemeralMessageId: 4 }));

    expect(await booksOf(-611)).toHaveLength(8);
    expect(telegram.map((call) => call.method)).toEqual([
      "sendMessage",
      "editEphemeralMessageReplyMarkup",
      "answerCallbackQuery",
      "editEphemeralMessageText",
      "answerCallbackQuery",
    ]);
    expect(telegram[3]?.payload).toMatchObject({ chat_id: -611, receiver_user_id: ALICE.id, ephemeral_message_id: 4 });
  });
});
