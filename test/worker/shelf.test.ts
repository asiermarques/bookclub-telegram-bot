import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, sendUpdate } from "./send-update.ts";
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
