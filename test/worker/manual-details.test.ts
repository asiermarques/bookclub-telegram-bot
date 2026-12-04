import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

describe("manual Book details through the Worker (US-005)", () => {
  it("asks the adder for Title — Author and completes the Book from their reply only", async () => {
    const telegram = stubTelegramApi(async () => new Response("blocked", { status: 503 }));
    await authorizeClub(-501);
    await sendUpdate(messageUpdate({ chatId: -501, from: ALICE, text: "/book_add https://amazon.example.com/dp/0441172717" }));

    const prompt = telegram.filter((call) => call.method === "sendMessage").at(-1);
    expect(String(prompt?.payload.text)).toContain("Title — Author");
    expect(await booksOf(-501)).toEqual([expect.objectContaining({ title: null, metadata_status: "failed" })]);
    const promptId = 7001; // 7000 is the acknowledgement
    const replyTo = { message_id: promptId, from: JSON.parse(env.BOT_INFO) };

    await sendUpdate(messageUpdate({ chatId: -501, from: BOB, text: "Wrong — Person", replyTo }));
    expect((await booksOf(-501))[0]?.title).toBeNull();

    const reply = messageUpdate({ chatId: -501, from: ALICE, text: "Dune — Frank Herbert", replyTo });
    await sendUpdate(reply);
    await sendUpdate(reply);
    expect(await booksOf(-501)).toEqual([
      expect.objectContaining({ title: "Dune", author: "Frank Herbert", metadata_status: "manual" }),
    ]);
  });
});
