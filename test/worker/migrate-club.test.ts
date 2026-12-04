import { afterEach, describe, expect, it, vi } from "vitest";
import type { Update } from "grammy/types";
import { ALICE, BOB, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

function migrationUpdate(fromChatId: number, toChatId: number): Update {
  return {
    update_id: 9000 + Math.abs(fromChatId),
    message: {
      message_id: 1,
      date: 0,
      chat: { id: fromChatId, type: "group", title: "Club" },
      from: ALICE,
      migrate_to_chat_id: toChatId,
    },
  } as Update;
}

describe("supergroup migration through the Worker (US-003)", () => {
  it("moves the Club's Books to the new chat id, idempotently, and keeps duplicate detection", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-301);
    await sendUpdate(messageUpdate({ chatId: -301, from: ALICE, text: "/book_add https://example.com/books/1" }));
    await sendUpdate(messageUpdate({ chatId: -301, from: BOB, text: "/book_add https://example.com/books/2" }));

    const migration = migrationUpdate(-301, -1000000000301);
    await sendUpdate(migration);
    await sendUpdate(migration);

    expect(await booksOf(-301)).toEqual([]);
    expect((await booksOf(-1000000000301)).map((b) => b.canonical_url)).toEqual([
      "https://example.com/books/1",
      "https://example.com/books/2",
    ]);

    await sendUpdate(messageUpdate({ chatId: -1000000000301, from: BOB, text: "/book_add https://example.com/books/1" }));
    expect(await booksOf(-1000000000301)).toHaveLength(2);
    expect(String(telegram.at(-1)?.payload.text)).toContain("already in the club");
  });
});
