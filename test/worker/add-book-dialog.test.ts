import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, callbackQueryUpdate, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

describe("the add-book dialog through the Worker (007 US-003)", () => {
  it("asks privately for the link, answers a mistake privately and adds the Book from the next answer once", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-601);
    const ephemeral = (text: string) => messageUpdate({ chatId: -601, from: ALICE, text, ephemeral: true });

    await sendUpdate(ephemeral("/book_add"));
    await sendUpdate(ephemeral("the name of the wind"));
    const answer = ephemeral("https://example.com/books/dune");
    await sendUpdate(answer);
    await sendUpdate(answer);

    expect(await booksOf(-601)).toEqual([expect.objectContaining({ canonical_url: "https://example.com/books/dune", added_by: ALICE.id })]);
    const sent = telegram.filter((call) => call.method === "sendMessage");
    const [prompt, mistake, announcement] = sent;
    expect(prompt?.payload).toMatchObject({ ephemeral_message_parameters: { receiver_user_id: ALICE.id } });
    expect(String(prompt?.payload.text)).toContain("Send me the book's link");
    expect(mistake?.payload).toMatchObject({ ephemeral_message_parameters: { receiver_user_id: ALICE.id } });
    expect(announcement?.payload).not.toHaveProperty("ephemeral_message_parameters");
    expect(String(announcement?.payload.text)).toContain("Alice added");
    expect(sent.filter((call) => String(call.payload.text).includes("Alice added"))).toHaveLength(1);
  });

  it("adds nothing after the Member taps Cancel on the prompt (US-004)", async () => {
    const telegram = stubTelegramApi();
    await authorizeClub(-602);
    const ephemeral = (text: string) => messageUpdate({ chatId: -602, from: ALICE, text, ephemeral: true });

    await sendUpdate(ephemeral("/book_add"));
    await sendUpdate(callbackQueryUpdate({ chatId: -602, from: ALICE, data: "ba:x", ephemeralMessageId: 88 }));
    await sendUpdate(ephemeral("https://example.com/books/dune"));

    expect(await booksOf(-602)).toEqual([]);
    const edit = telegram.find((call) => call.method === "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({ chat_id: -602, receiver_user_id: ALICE.id, ephemeral_message_id: 88, text: "Cancelled: no book added." });
  });
});
