import { afterEach, describe, expect, it, vi } from "vitest";
import { ALICE, BOB, messageUpdate } from "../support/telegram.ts";
import { authorizeClub, booksOf, sendUpdate } from "./send-update.ts";
import { stubTelegramApi } from "./telegram-api.ts";

afterEach(() => vi.restoreAllMocks());

const html = (head: string) =>
  new Response(`<!doctype html><html><head>${head}</head><body>…</body></html>`, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const DUNE_JSON_LD = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Book",
  name: "Dune",
  author: { "@type": "Person", name: "Frank Herbert" },
  image: "https://covers.example.com/dune.jpg",
  isbn: "978-0-441-17271-9",
})}</script>`;

const pages: Record<string, () => Response> = {
  "https://books.example.com/dune": () => html(DUNE_JSON_LD),
  "https://shop.example.com/dune-paperback": () => html(DUNE_JSON_LD),
  "https://blocked.example.com/item": () => new Response("Forbidden", { status: 403 }),
};

async function servePages(request: Request): Promise<Response> {
  return pages[request.url]?.() ?? new Response("not found", { status: 404 });
}

describe("metadata extraction through the Worker (US-004)", () => {
  it("acknowledges immediately, then edits the reply with the extracted title and author", async () => {
    const telegram = stubTelegramApi(servePages);
    await authorizeClub(-401);
    await sendUpdate(messageUpdate({ chatId: -401, from: ALICE, text: "/book_add https://books.example.com/dune" }));

    const [ack] = telegram.filter((call) => call.method === "sendMessage");
    expect(String(ack?.payload.text)).toContain("Fetching details");
    const edit = telegram.find((call) => call.method === "editMessageText");
    expect(String(edit?.payload.text)).toContain("Dune");
    expect(String(edit?.payload.text)).toContain("Frank Herbert");

    expect(await booksOf(-401)).toEqual([
      expect.objectContaining({
        title: "Dune",
        author: "Frank Herbert",
        cover_url: "https://covers.example.com/dune.jpg",
        isbn: "9780441172719",
        metadata_status: "extracted",
      }),
    ]);
  });

  it("keeps a single Book when another link resolves to an ISBN already in the Club", async () => {
    const telegram = stubTelegramApi(servePages);
    await authorizeClub(-402);
    await sendUpdate(messageUpdate({ chatId: -402, from: ALICE, text: "/book_add https://books.example.com/dune" }));
    await sendUpdate(messageUpdate({ chatId: -402, from: BOB, text: "/book_add https://shop.example.com/dune-paperback" }));

    expect((await booksOf(-402)).map((book) => book.canonical_url)).toEqual(["https://books.example.com/dune"]);
    const lastEdit = telegram.filter((call) => call.method === "editMessageText").at(-1);
    expect(String(lastEdit?.payload.text)).toContain("already in the club");
  });

  it("marks the metadata as failed when the page cannot be read", async () => {
    stubTelegramApi(servePages);
    await authorizeClub(-403);
    await sendUpdate(messageUpdate({ chatId: -403, from: ALICE, text: "/book_add https://blocked.example.com/item" }));

    expect(await booksOf(-403)).toEqual([expect.objectContaining({ title: null, metadata_status: "failed" })]);
  });
});
