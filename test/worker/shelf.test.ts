import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

describe("/book_shelf through the Worker (005)", () => {
  it("lists the Club's Books from D1, newest first, and nothing from other Clubs", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-701);
    await authorizeClub(-702);
    await sendUpdate(messageUpdate({ chatId: -701, from: ALICE, text: "/book_add https://example.com/first" }));
    await sendUpdate(messageUpdate({ chatId: -701, from: BOB, text: "/book_add https://example.com/second" }));
    await sendUpdate(messageUpdate({ chatId: -702, from: BOB, text: "/book_add https://example.com/elsewhere" }));

    await sendUpdate(messageUpdate({ chatId: -701, from: BOB, text: "/book_shelf" }));
    const text = String(telegram.at(-1)?.payload.text);
    expect(text).toContain("2 books");
    expect(text.indexOf("example.com/second")).toBeLessThan(text.indexOf("example.com/first"));
    expect(text).not.toContain("elsewhere");
  });

  it("pages a Member's Books, named from the member directory, when someone else taps", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-703);
    for (let n = 1; n <= 11; n++) {
      await sendUpdate(messageUpdate({ chatId: -703, from: ALICE, text: `/book_add https://example.com/alice/${n}` }));
    }
    await sendUpdate(messageUpdate({ chatId: -703, from: BOB, text: "/book_add https://example.com/bob" }));

    await sendUpdate(callbackQueryUpdate({ chatId: -703, from: BOB, data: `sh:m:${ALICE.id}:1` }));
    const edit = telegram.filter((call) => call.method === "editMessageText").at(-1);
    expect(String(edit?.payload.text)).toContain("Books added by Alice");
    expect(String(edit?.payload.text)).toContain("11 books");
    expect(String(edit?.payload.text)).toContain("page 2 of 2");
    expect(String(edit?.payload.text)).not.toContain("example.com/bob");

    await sendUpdate(callbackQueryUpdate({ chatId: -703, from: BOB, data: "sh:me" }));
    const mine = String(telegram.filter((call) => call.method === "editMessageText").at(-1)?.payload.text);
    expect(mine).toContain("Books added by Bob");
    expect(mine).toContain("1 book");
  });
});

describe("the private Shelf and its Reading views through the Worker (003)", () => {
  it("answers an ephemeral /book_shelf privately and edits it privately", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-721);
    for (let n = 1; n <= 11; n++) await sendUpdate(messageUpdate({ chatId: -721, from: ALICE, text: `/book_add https://example.com/p/${n}` }));
    telegram.length = 0;

    const command = messageUpdate({ chatId: -721, from: BOB, text: "/book_shelf", ephemeral: true });
    await sendUpdate(command);
    expect(telegram.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(telegram[0]?.payload).toMatchObject({
      chat_id: -721,
      reply_parameters: { ephemeral_message_id: command.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: BOB.id },
    });

    await sendUpdate(callbackQueryUpdate({ chatId: -721, from: BOB, data: "sh:a:1", ephemeralMessageId: 3 }));
    const edit = telegram.find((call) => call.method === "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({ chat_id: -721, receiver_user_id: BOB.id, ephemeral_message_id: 3 });
    expect(String(edit?.payload.text)).toContain("page 2 of 2");
  });

  it("shows who is reading what, and the history, from D1 and only for this Club", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-722);
    await authorizeClub(-723);
    await sendUpdate(messageUpdate({ chatId: -722, from: ALICE, text: "/book_add https://example.com/a" }));
    await sendUpdate(messageUpdate({ chatId: -722, from: ALICE, text: "/book_add https://example.com/b" }));
    await sendUpdate(messageUpdate({ chatId: -723, from: ALICE, text: "/book_add https://example.com/elsewhere" }));
    const [a, b] = (await booksOf(-722)).map((book) => book.id);
    const [elsewhere] = (await booksOf(-723)).map((book) => book.id);
    await sendUpdate(callbackQueryUpdate({ chatId: -722, from: ALICE, data: `rd:r:${a}` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -722, from: BOB, data: `rd:r:${a}` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -722, from: BOB, data: `rd:f:${b}` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -723, from: ALICE, data: `rd:w:${elsewhere}` }));

    await sendUpdate(callbackQueryUpdate({ chatId: -722, from: BOB, data: "sh:r:0" }));
    const readingNow = String(telegram.filter((call) => call.method === "editMessageText").at(-1)?.payload.text);
    expect(readingNow).toContain('<b>Reading</b>\n• <a href="https://example.com/a">example.com/a</a> — Alice, Bob');
    expect(readingNow).not.toContain("Want to read");
    expect(readingNow).not.toContain("example.com/b");

    await sendUpdate(callbackQueryUpdate({ chatId: -722, from: BOB, data: "sh:h:0" }));
    const history = String(telegram.filter((call) => call.method === "editMessageText").at(-1)?.payload.text);
    expect(history).toContain('<b>Finished</b>\n• <a href="https://example.com/b">example.com/b</a> — Bob');
    expect(history).not.toContain("elsewhere");
  });
});

describe("Ratings on the Shelf through the Worker (010)", () => {
  it("shows the Club's Ratings on Shelf entries and the Recommended view, from D1 and only for this Club", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-731);
    await authorizeClub(-732);
    await sendUpdate(messageUpdate({ chatId: -731, from: ALICE, text: "/book_add https://example.com/a" }));
    await sendUpdate(messageUpdate({ chatId: -731, from: ALICE, text: "/book_add https://example.com/b" }));
    await sendUpdate(messageUpdate({ chatId: -732, from: ALICE, text: "/book_add https://example.com/a" }));
    const [a, b] = (await booksOf(-731)).map((book) => book.id);
    const [elsewhere] = (await booksOf(-732)).map((book) => book.id);
    await sendUpdate(callbackQueryUpdate({ chatId: -731, from: ALICE, data: `rcs:${a}:4` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -731, from: BOB, data: `rcs:${a}:5` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -731, from: BOB, data: `rcs:${b}:5` }));
    await sendUpdate(callbackQueryUpdate({ chatId: -732, from: ALICE, data: `rcs:${elsewhere}:1` }));

    await sendUpdate(messageUpdate({ chatId: -731, from: BOB, text: "/book_shelf" }));
    const shelf = String(telegram.at(-1)?.payload.text);
    expect(shelf).toContain("example.com/a</a> · ★ 4.5 (2)");
    expect(shelf).toContain("example.com/b</a> · ★ 5.0 (1)");

    await sendUpdate(callbackQueryUpdate({ chatId: -731, from: BOB, data: "sh:s:0" }));
    const recommended = String(telegram.filter((call) => call.method === "editMessageText").at(-1)?.payload.text);
    expect(recommended).toContain("example.com/b</a> — ★ 5.0 (1)\nBob ★★★★★");
    expect(recommended).toContain("example.com/a</a> — ★ 4.5 (2)\nAlice ★★★★☆, Bob ★★★★★");
    expect(recommended.indexOf("example.com/b")).toBeLessThan(recommended.indexOf("example.com/a"));
  });
});
