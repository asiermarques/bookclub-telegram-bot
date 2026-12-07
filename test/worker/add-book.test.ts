import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

describe("/book_add through the Worker (US-002)", () => {
  it("stores a Club-scoped Book attributed to the Member and confirms with its link label", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-201);
    await sendUpdate(messageUpdate({ chatId: -201, from: ALICE, text: "/book_add https://example.com/books/123" }));

    const books = await booksOf(-201);
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({ canonical_url: "https://example.com/books/123", added_by: ALICE.id });
    const reply = telegram.find((call) => call.method === "sendMessage");
    expect(String(reply?.payload.text)).toContain("example.com/books/123");
  });

  it("does not duplicate a link added again with tracking parameters", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-202);
    await sendUpdate(messageUpdate({ chatId: -202, from: ALICE, text: "/book_add https://example.com/books/123" }));
    await sendUpdate(messageUpdate({ chatId: -202, from: BOB, text: "/book_add https://example.com/books/123?utm_source=tg" }));

    expect(await booksOf(-202)).toHaveLength(1);
    const replies = telegram.filter((call) => call.method === "sendMessage");
    expect(String(replies.at(-1)?.payload.text)).toContain("already in the club");
  });

  it("gives each Club its own Book for the same link", async () => {
    stubTelegramApi();
    await authorizeClub(-203);
    await authorizeClub(-204);
    await sendUpdate(messageUpdate({ chatId: -203, from: ALICE, text: "/book_add https://example.com/books/123" }));
    await sendUpdate(messageUpdate({ chatId: -204, from: ALICE, text: "/book_add https://example.com/books/123" }));

    expect(await booksOf(-203)).toHaveLength(1);
    expect(await booksOf(-204)).toHaveLength(1);
  });

  it("stores exactly one Book when Telegram delivers the same update twice", async () => {
    stubTelegramApi();
    await authorizeClub(-205);
    const update = messageUpdate({ chatId: -205, from: ALICE, text: "/book_add https://example.com/books/9" });
    await sendUpdate(update);
    await sendUpdate(update);

    expect(await booksOf(-205)).toHaveLength(1);
  });

  it("answers an ephemeral /book_add's mistakes privately and announces the new Book publicly (007 US-002)", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-206);
    const bad = messageUpdate({ chatId: -206, from: ALICE, text: "/book_add the name of the wind", ephemeral: true });
    await sendUpdate(bad);
    await sendUpdate(messageUpdate({ chatId: -206, from: ALICE, text: "/book_add https://example.com/books/7", ephemeral: true }));

    expect(await booksOf(-206)).toHaveLength(1);
    const [usage, announcement] = telegram.filter((call) => call.method === "sendMessage");
    expect(usage?.payload).toMatchObject({ ephemeral_message_parameters: { receiver_user_id: ALICE.id } });
    expect(announcement?.payload).not.toHaveProperty("ephemeral_message_parameters");
    expect(announcement?.payload).toMatchObject({ link_preview_options: { url: "https://example.com/books/7" } });
    expect(String(announcement?.payload.text)).toContain("Alice added");
  });
});
