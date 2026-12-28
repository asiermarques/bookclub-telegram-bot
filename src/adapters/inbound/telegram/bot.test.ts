import type { Update } from "grammy/types";
import { describe, expect, it, vi } from "vitest";
import { botFixture } from "../../../../test/support/bot-fixture.ts";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { ALICE, BOB, CLUB_A, CLUB_B, botMembershipUpdate, callbackQueryUpdate, callsOf, lastText, messageUpdate, privateMessageUpdate, TEST_BOT_INFO } from "../../../../test/support/telegram.ts";

describe("private chats (004 US-004)", () => {
  it.each([
    ["a Bot operator", "/book_add https://example.com/books/1", ALICE],
    ["a Bot operator", "/start", ALICE],
    ["anyone else", "/book_remove", BOB],
    ["anyone else", "hello", BOB],
  ])("tells %s who sends %j that the bot is private, without reading Club data", async (_who, text, from) => {
    const { bot, calls, books, authorizations } = botFixture();
    const checks = vi.spyOn(authorizations, "isAuthorized");
    await bot.handleUpdate(privateMessageUpdate(from, text));

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload.chat_id).toBe(from.id);
    expect(lastText(calls)).toContain("private");
    expect(lastText(calls)).toContain("only work in groups authorized by my operators");
    expect(lastText(calls)).not.toMatch(/add me|add members/i);
    expect(checks).not.toHaveBeenCalled();
    expect(books.books).toEqual([]);
  });
});

describe("/book_add in a Club", () => {
  it("adds the Book to the Club of the chat and replies with its link label", async () => {
    const { bot, calls, books, members } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/books/123" }));

    expect(books.books).toEqual([expect.objectContaining({ clubId: CLUB_A, addedBy: ALICE.id })]);
    expect(members.members.get(ALICE.id)?.displayName).toBe("Alice");
    const [reply] = callsOf(calls, "sendMessage");
    expect(reply?.payload).toMatchObject({ chat_id: CLUB_A, parse_mode: "HTML" });
    expect(String(reply?.payload.text)).toContain("example.com/books/123");
  });

  it("accepts the command addressed to the bot (/book_add@bot)", async () => {
    const { bot, books } = botFixture();
    await bot.handleUpdate(
      messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add@book_club_test_bot https://example.com/books/123" }),
    );
    expect(books.books).toHaveLength(1);
  });

  it("says the Book is already in the Club when the link was added before", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/books/123" }));
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/books/123?utm_source=tg" }));

    expect(books.books).toHaveLength(1);
    expect(lastText(calls)).toContain("already in the club");
    expect(lastText(calls)).toContain("example.com/books/123");
  });

  it.each(["/book_add", "/book_add http://example.com/books/123", "/book_add the name of the wind"])(
    "replies with a usage hint and stores nothing for %j",
    async (text) => {
      const { bot, calls, books } = botFixture();
      await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text }));
      expect(books.books).toEqual([]);
      expect(lastText(calls)).toContain("/book_add https://");
    },
  );
});

describe("Book announcement (007 US-001)", () => {
  const DUNE = "https://example.com/dune";
  const dunePreview = { link_preview_options: { url: DUNE } };
  const add = (from = ALICE, text = `/book_add ${DUNE}`) => messageUpdate({ chatId: CLUB_A, from, text });

  it("names the adder, links the Book's label to its link and previews that link", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(add());

    const [ack] = callsOf(calls, "sendMessage");
    expect(ack?.payload).toMatchObject({ chat_id: CLUB_A, parse_mode: "HTML", ...dunePreview });
    expect(ack?.payload.text).toBe(`📚 Alice added <a href="${DUNE}">example.com/dune</a> to the club. Fetching details…`);
  });

  it("links and previews the Book's canonical link, not the raw one", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(add(ALICE, `/book_add ${DUNE}?utm_source=tg#top`));

    const [ack] = callsOf(calls, "sendMessage");
    expect(ack?.payload).toMatchObject(dunePreview);
    expect(String(ack?.payload.text)).toContain(`<a href="${DUNE}">`);
  });

  it("keeps the adder, the linked title and the preview when the details are read", async () => {
    const { bot, calls, extractor, settle } = botFixture();
    extractor.pages.set(DUNE, { title: "Dune", author: "Frank Herbert", coverUrl: "https://covers.example.com/dune.jpg" });
    await bot.handleUpdate(add());
    await settle();

    const [edit] = callsOf(calls, "editMessageText");
    expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, message_id: 5000, parse_mode: "HTML", ...dunePreview });
    expect(edit?.payload.text).toBe(`📚 Alice added <a href="${DUNE}">Dune</a> by Frank Herbert to the club.`);
  });

  it("keeps the adder, the linked label and the preview when the details can't be read", async () => {
    const { bot, calls, settle } = botFixture();
    await bot.handleUpdate(add());
    await settle();

    const [edit] = callsOf(calls, "editMessageText");
    expect(edit?.payload).toMatchObject(dunePreview);
    expect(edit?.payload.text).toBe(`📚 Alice added <a href="${DUNE}">example.com/dune</a> to the club, but I couldn't read its details.`);
  });

  it("escapes the adder's name and the Book's title", async () => {
    const { bot, calls, extractor, settle } = botFixture();
    extractor.pages.set(DUNE, { title: "<b>Dune</b>" });
    await bot.handleUpdate(add({ ...BOB, first_name: "<b>Bob</b>", last_name: "& Co" }));
    await settle();

    expect(String(callsOf(calls, "sendMessage")[0]?.payload.text)).toContain("📚 &lt;b&gt;Bob&lt;/b&gt; &amp; Co added");
    const edited = String(callsOf(calls, "editMessageText")[0]?.payload.text);
    expect(edited).toContain("📚 &lt;b&gt;Bob&lt;/b&gt; &amp; Co added");
    expect(edited).toContain(">&lt;b&gt;Dune&lt;/b&gt;</a>");
  });
});

describe("private /book_add (007 US-002)", () => {
  const DUNE = "https://example.com/dune";
  const ephemeralAdd = (text: string, from = ALICE) => messageUpdate({ chatId: CLUB_A, from, text, ephemeral: true });
  const privately = (update: Update, to = ALICE) => ({
    reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
    ephemeral_message_parameters: { receiver_user_id: to.id },
  });

  it.each(["/book_add http://example.com/books/123", "/book_add the name of the wind"])(
    "tells only the sender how to add a Book for %j, storing nothing",
    async (text) => {
      const { bot, calls, books } = botFixture();
      const update = ephemeralAdd(text);
      await bot.handleUpdate(update);

      expect(books.books).toEqual([]);
      expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
      expect(calls[0]?.payload).toMatchObject({ chat_id: CLUB_A, ...privately(update) });
      expect(lastText(calls)).toContain("/book_add https://");
    },
  );

  it("tells only the sender the Book is already in the Club", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(ephemeralAdd(`/book_add ${DUNE}`, BOB));
    calls.length = 0;
    const update = ephemeralAdd(`/book_add ${DUNE}?utm_source=tg`);
    await bot.handleUpdate(update);

    expect(books.books).toHaveLength(1);
    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject(privately(update));
    expect(lastText(calls)).toContain("already in the club");
  });

  it("announces a new Book in the group as a new message, not as a reply to the private command", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(ephemeralAdd(`/book_add ${DUNE}`));

    expect(books.books).toHaveLength(1);
    const [announcement] = callsOf(calls, "sendMessage");
    expect(announcement?.payload).toMatchObject({ chat_id: CLUB_A, link_preview_options: { url: DUNE } });
    expect(announcement?.payload).not.toHaveProperty("reply_parameters");
    expect(announcement?.payload).not.toHaveProperty("ephemeral_message_parameters");
    expect(String(announcement?.payload.text)).toContain("Alice added");
  });

  it("asks the adder for the details in reply to the announcement, and takes the first reply with a title", async () => {
    const { bot, calls, books, settle } = botFixture();
    await bot.handleUpdate(ephemeralAdd("/book_add https://amazon.example.com/dp/123"));
    await settle();

    const [announcement, request] = callsOf(calls, "sendMessage");
    expect(String(announcement?.payload.text)).toContain("Alice added");
    expect(request?.payload).toMatchObject({
      chat_id: CLUB_A,
      reply_parameters: { message_id: 5000 }, // the announcement
      reply_markup: { force_reply: true, selective: true },
    });
    expect(String(request?.payload.text)).toContain(`tg://user?id=${ALICE.id}`);

    const replyTo = { message_id: 5001, from: TEST_BOT_INFO };
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "Dune — Frank Herbert", replyTo }));
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "Wrong — Person", replyTo }));
    expect(books.books[0]).toMatchObject({ title: "Dune", author: "Frank Herbert", metadataStatus: "manual" });
  });
});

describe("private link dialog (007 US-003)", () => {
  const DUNE = "https://example.com/dune";
  const ephemeral = (text: string, from = ALICE, chatId = CLUB_A) => messageUpdate({ chatId, from, text, ephemeral: true });
  const privately = (update: Update, to = ALICE) => ({
    chat_id: CLUB_A,
    reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
    ephemeral_message_parameters: { receiver_user_id: to.id },
  });

  /** Alice opened a dialog in CLUB_A; calls are cleared. */
  async function openDialog() {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(ephemeral("/book_add"));
    fixture.calls.length = 0;
    return fixture;
  }

  it("asks only the sender of a bare ephemeral /book_add for the Book's link", async () => {
    const { bot, calls, books } = botFixture();
    const update = ephemeral("/book_add");
    await bot.handleUpdate(update);

    expect(books.books).toEqual([]);
    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject(privately(update));
    expect(lastText(calls)).toContain("Send me the book's link");
    expect(lastText(calls)).toContain("https://");
  });

  it("adds the Book from the answer, announces it publicly and closes the dialog", async () => {
    const { bot, calls, books } = await openDialog();
    await bot.handleUpdate(ephemeral(DUNE));

    expect(books.books).toEqual([expect.objectContaining({ clubId: CLUB_A, canonicalUrl: DUNE, addedBy: ALICE.id })]);
    const [announcement] = callsOf(calls, "sendMessage");
    expect(announcement?.payload).toMatchObject({ chat_id: CLUB_A, link_preview_options: { url: DUNE } });
    expect(announcement?.payload).not.toHaveProperty("ephemeral_message_parameters");
    expect(announcement?.payload).not.toHaveProperty("reply_parameters");
    expect(String(announcement?.payload.text)).toContain("Alice added");

    calls.length = 0;
    await bot.handleUpdate(ephemeral("https://example.com/other"));
    expect(books.books).toHaveLength(1);
    expect(callsOf(calls, "sendMessage")).toEqual([]);
  });

  it("tells only the Member to send an https:// link, and keeps the dialog open", async () => {
    const { bot, calls, books } = await openDialog();
    const answer = ephemeral("the name of the wind");
    await bot.handleUpdate(answer);

    expect(books.books).toEqual([]);
    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject(privately(answer));
    expect(lastText(calls)).toContain("https://");
    expect(lastText(calls)).not.toContain("/book_add");

    await bot.handleUpdate(ephemeral(DUNE));
    expect(books.books).toHaveLength(1);
  });

  it("tells only the Member the Book is already in the Club, and keeps the dialog open", async () => {
    const { bot, calls, books } = await openDialog();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: `/book_add ${DUNE}` }));
    calls.length = 0;
    const answer = ephemeral(DUNE);
    await bot.handleUpdate(answer);

    expect(books.books).toHaveLength(1);
    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject(privately(answer));
    expect(lastText(calls)).toContain("already in the club");

    await bot.handleUpdate(ephemeral("https://example.com/other"));
    expect(books.books).toHaveLength(2);
  });

  it("replaces an open dialog with a new one, adding a single Book", async () => {
    const { bot, books } = await openDialog();
    await bot.handleUpdate(ephemeral("/book_add"));
    await bot.handleUpdate(ephemeral(DUNE));
    await bot.handleUpdate(ephemeral("https://example.com/other"));
    expect(books.books).toHaveLength(1);
  });

  it.each([
    ["no dialog", async () => botFixture()],
    ["a dialog opened only in another Club", async () => {
      const fixture = botFixture();
      await fixture.bot.handleUpdate(ephemeral("/book_add", ALICE, CLUB_B));
      fixture.calls.length = 0;
      return fixture;
    }],
  ])("adds nothing from a Member's ephemeral text when they have %s in the Club", async (_case, setUp) => {
    const { bot, calls, books } = await setUp();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await bot.handleUpdate(ephemeral(DUNE));
    info.mockRestore();
    expect(books.books).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("only takes answers from the Member who opened the dialog", async () => {
    const { bot, calls, books } = await openDialog();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await bot.handleUpdate(ephemeral(DUNE, BOB));
    info.mockRestore();
    expect(books.books).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("ignores a plain message from a Member with an open dialog", async () => {
    const { bot, calls, books } = await openDialog();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: DUNE }));
    expect(books.books).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("adds and announces once when Telegram delivers the answer twice", async () => {
    const { bot, calls, books, extractor, settle } = await openDialog();
    extractor.pages.set(DUNE, { title: "Dune" });
    const answer = ephemeral(DUNE);
    await bot.handleUpdate(answer);
    await bot.handleUpdate(answer);
    await settle();

    expect(books.books).toHaveLength(1);
    expect(callsOf(calls, "sendMessage")).toHaveLength(1);
  });

  it("keeps answering a bare /book_add sent as a normal message with the public usage message", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add" }));
    expect(calls[0]?.payload).not.toHaveProperty("ephemeral_message_parameters");
    expect(lastText(calls)).toContain("/book_add https://");
  });
});

describe("cancelling the link dialog (007 US-004)", () => {
  const DUNE = "https://example.com/dune";
  const ephemeral = (text: string, chatId = CLUB_A) => messageUpdate({ chatId, from: ALICE, text, ephemeral: true });
  const cancelTap = (chatId = CLUB_A) => callbackQueryUpdate({ chatId, from: ALICE, data: "ba:x", ephemeralMessageId: 77 });

  it("puts a single Cancel button on the private prompt", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(ephemeral("/book_add"));
    expect(calls[0]?.payload.reply_markup).toEqual({ inline_keyboard: [[{ text: "Cancel", callback_data: "ba:x" }]] });
  });

  it("closes the dialog and tells only the Member, editing the prompt without buttons", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(ephemeral("/book_add"));
    calls.length = 0;
    await bot.handleUpdate(cancelTap());

    expect(calls.map((call) => call.method)).toEqual(["editEphemeralMessageText", "answerCallbackQuery"]);
    expect(calls[0]?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: ALICE.id, ephemeral_message_id: 77, text: "Cancelled: no book added." });
    expect(calls[0]?.payload).not.toHaveProperty("reply_markup");

    calls.length = 0;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await bot.handleUpdate(ephemeral(DUNE));
    info.mockRestore();
    expect(books.books).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("only edits the prompt when there is no open dialog any more", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(ephemeral("/book_add"));
    await bot.handleUpdate(ephemeral(DUNE));
    calls.length = 0;
    await bot.handleUpdate(cancelTap());

    expect(calls.map((call) => call.method)).toEqual(["editEphemeralMessageText", "answerCallbackQuery"]);
    expect(books.books).toHaveLength(1);
  });

  it("never closes the Member's dialog in another Club", async () => {
    const { bot, books } = botFixture();
    await bot.handleUpdate(ephemeral("/book_add"));
    await bot.handleUpdate(cancelTap(CLUB_B));
    await bot.handleUpdate(ephemeral(DUNE));
    expect(books.books).toHaveLength(1);
  });
});

describe("live test support for private answers (007 US-002)", () => {
  it("logs the structure of an ephemeral text no handler takes, never its text, and answers nothing", async () => {
    const { bot, calls, books } = botFixture();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const update = messageUpdate({ chatId: CLUB_A, from: ALICE, text: "https://example.com/secret", ephemeral: true });
    await bot.handleUpdate(update);

    expect(calls).toEqual([]);
    expect(books.books).toEqual([]);
    expect(info).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(info.mock.calls[0]);
    expect(logged).not.toContain("secret");
    expect(info.mock.calls[0]?.[1]).toEqual({
      ephemeral_message_id: update.message?.ephemeral_message_id,
      has_reply_to_message: false,
      has_receiver_user: false,
    });
    info.mockRestore();
  });

  it("logs nothing for a plain group message", async () => {
    const { bot } = botFixture();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "hello" }));
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });
});

describe("supergroup migration", () => {
  it("moves the Club's Books to the new chat id without replying", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/books/1" }));
    calls.length = 0;

    await bot.handleUpdate({
      update_id: 77,
      message: { message_id: 9, date: 0, chat: { id: CLUB_A, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: -100777 },
    } as Update);

    expect(books.books.map((book) => book.clubId)).toEqual([-100777]);
    expect(calls).toEqual([]);
  });
});

describe("supergroup migration seen from the new supergroup (004 US-002)", () => {
  it("moves the Club's Books and authorization on migrate_from_chat_id, without replying", async () => {
    const { bot, calls, books, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member", chatType: "group" }));
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, chatType: "group", text: "/book_add https://example.com/books/1" }));
    calls.length = 0;

    await bot.handleUpdate({
      update_id: 78,
      message: { message_id: 1, date: 0, chat: { id: -100777, type: "supergroup", title: "Club" }, from: ALICE, migrate_from_chat_id: CLUB_A },
    } as Update);

    expect(books.books.map((book) => book.clubId)).toEqual([-100777]);
    expect([...authorizations.byClub.keys()]).toEqual([-100777]);
    expect(calls).toEqual([]);
  });
});

describe("bot membership changes (004 US-001)", () => {
  it.each(["member", "administrator"] as const)("authorizes the Club when a Bot operator adds the bot as %s, silently", async (newStatus) => {
    const { bot, calls, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus }));
    expect(authorizations.byClub.get(toClubId(CLUB_A))?.by).toBe(ALICE.id);
    expect(calls).toEqual([]);
  });

  it("authorizes a basic group as well as a supergroup", async () => {
    const { bot, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member", chatType: "group" }));
    expect(authorizations.byClub.has(toClubId(CLUB_A))).toBe(true);
  });

  it("does not authorize the Club when someone who isn't a Bot operator adds the bot", async () => {
    const { bot, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "left", newStatus: "member" }));
    expect(authorizations.byClub.size).toBe(0);
  });

  it("does not authorize anything when no Bot operators are configured", async () => {
    const { bot, authorizations } = botFixture({ operators: "", authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member" }));
    expect(authorizations.byClub.size).toBe(0);
  });

  it("treats a promotion of the bot already in the group as no addition", async () => {
    const { bot, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member" }));
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "member", newStatus: "administrator" }));
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_B, from: ALICE, oldStatus: "member", newStatus: "administrator" }));
    expect(authorizations.byClub.get(toClubId(CLUB_A))?.by).toBe(ALICE.id);
    expect(authorizations.byClub.has(toClubId(CLUB_B))).toBe(false);
  });

  it.each(["left", "kicked"] as const)("revokes the authorization when the bot's status becomes %s, keeping the Books", async (newStatus) => {
    const { bot, authorizations, books } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member" }));
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/books/1" }));

    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "administrator", newStatus }));

    expect(authorizations.byClub.size).toBe(0);
    expect(books.books).toHaveLength(1);
  });

  it("ignores membership changes in private chats (a user blocking the bot)", async () => {
    const { bot, calls, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate({
      update_id: 79,
      my_chat_member: {
        chat: { id: ALICE.id, type: "private", first_name: "Alice" },
        from: ALICE,
        date: 0,
        old_chat_member: { status: "member", user: TEST_BOT_INFO },
        new_chat_member: { status: "kicked", user: TEST_BOT_INFO, until_date: 0 },
      },
    } as Update);
    expect(authorizations.byClub.size).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe("metadata after /book_add", () => {
  const add = (text = "/book_add https://example.com/dune") => messageUpdate({ chatId: CLUB_A, from: ALICE, text });

  it("acknowledges right away and edits that message with the extracted details", async () => {
    const { bot, calls, extractor, settle } = botFixture();
    extractor.pages.set("https://example.com/dune", {
      title: "Dune",
      author: "Frank Herbert",
      coverUrl: "https://covers.example.com/dune.jpg",
    });

    extractor.pause();
    await bot.handleUpdate(add());
    const [ack] = callsOf(calls, "sendMessage");
    expect(String(ack?.payload.text)).toContain("Fetching details");
    expect(callsOf(calls, "editMessageText")).toEqual([]);

    extractor.resume();
    await settle();
    const [edit] = callsOf(calls, "editMessageText");
    expect(edit?.payload).toMatchObject({
      chat_id: CLUB_A,
      message_id: 5000,
      parse_mode: "HTML",
      link_preview_options: { url: "https://example.com/dune" },
    });
    expect(String(edit?.payload.text)).toContain(">Dune</a>");
    expect(String(edit?.payload.text)).toContain("Frank Herbert");
  });

  it("displays extracted HTML literally", async () => {
    const { bot, calls, extractor, settle } = botFixture();
    extractor.pages.set("https://example.com/dune", { title: "<b>x</b>", author: "<i>y</i> & z" });
    await bot.handleUpdate(add());
    await settle();
    const text = String(callsOf(calls, "editMessageText")[0]?.payload.text);
    expect(text).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(text).toContain("&lt;i&gt;y&lt;/i&gt; &amp; z");
  });

  it("says the Book is already in the Club when its ISBN matches another Book", async () => {
    const { bot, calls, extractor, settle, books } = botFixture();
    extractor.pages.set("https://example.com/dune", { title: "Dune", isbn: "9780441172719" });
    extractor.pages.set("https://shop.example.com/dune", { title: "Dune (paperback)", isbn: "0441172717" });
    await bot.handleUpdate(add());
    await bot.handleUpdate(add("/book_add https://shop.example.com/dune"));
    await settle();

    expect(books.books).toHaveLength(1);
    expect(String(callsOf(calls, "editMessageText").at(-1)?.payload.text)).toContain("already in the club: <b>Dune</b>");
  });

  it("keeps the link label and says the details could not be read when extraction fails", async () => {
    const { bot, calls, settle } = botFixture();
    await bot.handleUpdate(add());
    await settle();
    const text = String(callsOf(calls, "editMessageText")[0]?.payload.text);
    expect(text).toContain("example.com/dune");
    expect(text).toContain("couldn't read");
  });

  it("does not fetch anything when the link was already in the Club", async () => {
    const { bot, calls, settle } = botFixture();
    await bot.handleUpdate(add());
    await settle();
    calls.length = 0;
    await bot.handleUpdate(add());
    await settle();
    expect(callsOf(calls, "editMessageText")).toEqual([]);
  });
});

describe("manual Book details (US-005)", () => {
  async function addUnreadableBook() {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://amazon.example.com/dp/123" }));
    await fixture.settle();
    const prompt = callsOf(fixture.calls, "sendMessage").at(-1);
    const promptId = 5001; // 5000 is the acknowledgement
    return { ...fixture, prompt, promptId };
  }

  const replyTo = (promptId: number, from: typeof ALICE, text: string) =>
    messageUpdate({ chatId: CLUB_A, from, text, replyTo: { message_id: promptId, from: TEST_BOT_INFO } });

  it("asks the adder, in a forced reply to the announcement (007 US-002), for the title and author", async () => {
    const { prompt } = await addUnreadableBook();
    expect(prompt?.payload).toMatchObject({
      chat_id: CLUB_A,
      parse_mode: "HTML",
      reply_parameters: { message_id: 5000 }, // the announcement
      reply_markup: { force_reply: true, selective: true },
    });
    expect(String(prompt?.payload.text)).toContain("Title — Author");
    expect(String(prompt?.payload.text)).toContain(`tg://user?id=${ALICE.id}`);
    expect(String(prompt?.payload.text)).toContain("amazon.example.com/dp/123");
  });

  it("completes the Book from the adder's reply and confirms", async () => {
    const { bot, calls, books, promptId } = await addUnreadableBook();
    await bot.handleUpdate(replyTo(promptId, ALICE, "Dune — Frank Herbert"));

    expect(books.books[0]).toMatchObject({ title: "Dune", author: "Frank Herbert", metadataStatus: "manual" });
    expect(lastText(calls)).toContain("<b>Dune</b>");
    expect(lastText(calls)).toContain("Frank Herbert");
  });

  it("accepts a title-only reply", async () => {
    const { bot, books, promptId } = await addUnreadableBook();
    await bot.handleUpdate(replyTo(promptId, ALICE, "Dune"));
    expect(books.books[0]).toMatchObject({ title: "Dune", author: null });
  });

  it("completes the Book from another Member's reply (BR-006)", async () => {
    const { bot, calls, books, promptId } = await addUnreadableBook();
    await bot.handleUpdate(replyTo(promptId, BOB, "Dune — Frank Herbert"));

    expect(books.books[0]).toMatchObject({ title: "Dune", author: "Frank Herbert", metadataStatus: "manual" });
    expect(lastText(calls)).toContain("<b>Dune</b>");
  });

  it("ignores later replies once the Book has a title (EDGE-004)", async () => {
    const { bot, calls, books, promptId } = await addUnreadableBook();
    await bot.handleUpdate(replyTo(promptId, BOB, "Dune — Frank Herbert"));
    calls.length = 0;
    await bot.handleUpdate(replyTo(promptId, ALICE, "Something — Else"));
    expect(books.books[0]).toMatchObject({ title: "Dune", author: "Frank Herbert" });
    expect(calls).toEqual([]);
  });

  it("ignores replies to other messages", async () => {
    const { bot, calls, books } = await addUnreadableBook();
    calls.length = 0;
    await bot.handleUpdate(replyTo(4242, ALICE, "Dune"));
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "Dune — Frank Herbert" }));
    expect(books.books[0]?.title).toBeNull();
    expect(calls).toEqual([]);
  });

  it("does not ask for details when the title was extracted", async () => {
    const { bot, calls, extractor, settle } = botFixture();
    extractor.pages.set("https://example.com/dune", { title: "Dune" });
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/dune" }));
    await settle();
    expect(callsOf(calls, "sendMessage")).toHaveLength(1);
  });
});

describe("manual Book details hint", () => {
  it("reminds the adder of the expected format when the reply has no title", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://amazon.example.com/dp/9" }));
    await fixture.settle();
    await fixture.bot.handleUpdate(
      messageUpdate({ chatId: CLUB_A, from: ALICE, text: " — Frank Herbert", replyTo: { message_id: 5001, from: TEST_BOT_INFO } }),
    );
    expect(lastText(fixture.calls)).toContain("Title — Author");
    expect(fixture.books.books[0]?.title).toBeNull();
  });
});

describe("/book_remove (US-006)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

  async function clubWithBooks() {
    const fixture = botFixture();
    fixture.extractor.pages.set("https://example.com/x", { title: "Book X", author: "Ann" });
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/x" }));
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/y" }));
    await fixture.settle();
    fixture.calls.length = 0;
    const bookX = fixture.books.books.find((book) => book.canonicalUrl === "https://example.com/x")!;
    return { ...fixture, bookX };
  }

  it("offers only the requester's Books", async () => {
    const { bot, calls, bookX } = await clubWithBooks();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove" }));

    const keyboard = keyboardOf(callsOf(calls, "sendMessage")[0]);
    expect(keyboard.flat()).toEqual([{ text: "Book X — Ann", callback_data: `rm:${bookX.id}` }]);
  });

  it("removes the Book when the adder taps it, and confirms", async () => {
    const { bot, calls, books, bookX } = await clubWithBooks();
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rm:${bookX.id}` }));

    expect(books.books.map((book) => book.id)).not.toContain(bookX.id);
    expect(String(callsOf(calls, "editMessageText")[0]?.payload.text)).toContain("Removed <b>Book X — Ann</b>");
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("refuses a tap from a Member who did not add the Book", async () => {
    const { bot, calls, books, bookX } = await clubWithBooks();
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rm:${bookX.id}` }));

    expect(books.books.map((book) => book.id)).toContain(bookX.id);
    expect(callsOf(calls, "answerCallbackQuery")[0]?.payload).toMatchObject({
      text: expect.stringContaining("Only the member who added"),
      show_alert: true,
    });
    expect(callsOf(calls, "editMessageText")).toEqual([]);
  });

  it("only says the Book no longer exists when it was already removed", async () => {
    const { bot, calls, bookX } = await clubWithBooks();
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rm:${bookX.id}` }));
    calls.length = 0;
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rm:${bookX.id}` }));

    expect(calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(calls[0]?.payload.text).toContain("no longer exists");
  });

  it("never removes a Book of another Club, whatever the button says", async () => {
    const { bot, books, bookX } = await clubWithBooks();
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: ALICE, data: `rm:${bookX.id}` }));
    expect(books.books.map((book) => book.id)).toContain(bookX.id);
  });

  it("says there is nothing to remove when the Member added no Books", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove" }));
    expect(lastText(calls)).toContain("nothing to remove");
    expect(keyboardOf(calls[0])).toEqual([]);
  });

  it("pages long lists and only lets the requester turn pages", async () => {
    const { bot, calls, books } = botFixture();
    for (let i = 1; i <= 12; i++) {
      await books.addIfAbsent({
        clubId: toClubId(CLUB_A),
        id: `b${i}`,
        canonicalUrl: `https://example.com/${i}`,
        addedBy: toMemberId(ALICE.id),
        addedAt: new Date(i),
      });
    }
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove" }));
    const firstPage = keyboardOf(callsOf(calls, "sendMessage")[0]);
    const bookButtons = (keyboard: Keyboard) => keyboard.flat().filter((button) => button.callback_data.startsWith("rm:"));
    expect(bookButtons(firstPage)).toHaveLength(8);
    const next = firstPage.flat().find((button) => button.text.includes("Next"));
    expect(next?.callback_data).toBe(`rmp:${ALICE.id}:1`);

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: next!.callback_data }));
    expect(callsOf(calls, "editMessageReplyMarkup")).toEqual([]);

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: next!.callback_data }));
    const secondPage = keyboardOf(callsOf(calls, "editMessageReplyMarkup")[0]);
    expect(bookButtons(secondPage).map((button) => button.callback_data)).toEqual(["rm:b9", "rm:b10", "rm:b11", "rm:b12"]);
    expect(secondPage.flat().some((button) => button.text.includes("Previous"))).toBe(true);
  });
});

describe("private removal (006 US-001)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const publicEdits = (calls: ReturnType<typeof botFixture>["calls"]) =>
    calls.filter((call) => call.method === "editMessageText" || call.method === "editMessageReplyMarkup");

  /** Alice added Books 1..count to CLUB_A (b1 oldest); Bob is reading b1. */
  async function aliceAdded(count: number, clubId = CLUB_A) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id: `b${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n) });
    }
    if (count > 0) await fixture.readings.setStatus(toClubId(clubId), toMemberId(BOB.id), "b1", "reading", new Date(0));
    return fixture;
  }

  it("answers an ephemeral /book_remove with the requester's first 8 Books, privately", async () => {
    const { bot, calls } = await aliceAdded(10);
    const update = messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove", ephemeral: true });
    await bot.handleUpdate(update);

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    const [reply] = calls;
    expect(reply?.payload).toMatchObject({
      chat_id: CLUB_A,
      text: "Which of your books do you want to remove?",
      reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: ALICE.id },
    });
    expect(keyboardOf(reply).flat().filter((button) => button.callback_data.startsWith("rm:"))).toHaveLength(8);
  });

  it("tells only the requester there is nothing to remove", async () => {
    const { bot, calls } = await aliceAdded(0);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove", ephemeral: true }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(String(reply?.payload.text)).toContain("nothing to remove");
    expect(reply?.payload.ephemeral_message_parameters).toEqual({ receiver_user_id: ALICE.id });
  });

  it("turns the page of an ephemeral list by editing its buttons for the requester only", async () => {
    const { bot, calls } = await aliceAdded(10);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rmp:${ALICE.id}:1`, ephemeralMessageId: 55 }));

    expect(publicEdits(calls)).toEqual([]);
    const [edit] = callsOf(calls, "editEphemeralMessageReplyMarkup");
    expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: ALICE.id, ephemeral_message_id: 55 });
    expect(keyboardOf(edit).flat().map((button) => button.callback_data)).toEqual(["rm:b9", "rm:b10", `rmp:${ALICE.id}:0`]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("removes a Book and its Readings from an ephemeral list, confirming only in that message", async () => {
    const { bot, calls, books, readings } = await aliceAdded(2);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rm:b1", ephemeralMessageId: 56 }));

    expect(books.books.map((book) => book.id)).toEqual(["b2"]);
    expect(readings.readings).toEqual([]);
    expect(callsOf(calls, "sendMessage")).toEqual([]);
    expect(publicEdits(calls)).toEqual([]);
    const [edit] = callsOf(calls, "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: ALICE.id, ephemeral_message_id: 56, parse_mode: "HTML" });
    expect(String(edit?.payload.text)).toContain("Removed <b>example.com/1</b>");
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("never removes a Book of another Club from an ephemeral list, whatever the button says", async () => {
    const { bot, calls, books } = await aliceAdded(1, CLUB_B);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rm:b1", ephemeralMessageId: 57 }));

    expect(books.books.map((book) => book.id)).toEqual(["b1"]);
    expect(calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
  });

  it("treats an ephemeral page edit that changes nothing as done", async () => {
    const fixture = await aliceAdded(10);
    fixture.bot.api.config.use(async (prev, method, payload, signal) =>
      method === "editEphemeralMessageReplyMarkup"
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ({ ok: false, error_code: 400, description: "Bad Request: message is not modified" } as any)
        : prev(method, payload, signal),
    );
    await expect(
      fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rmp:${ALICE.id}:1`, ephemeralMessageId: 58 })),
    ).resolves.toBeUndefined();
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("keeps answering a /book_remove sent as a normal message publicly", async () => {
    const { bot, calls } = await aliceAdded(2);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_remove" }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(reply?.payload.reply_parameters).toBeUndefined();
    expect(reply?.payload.ephemeral_message_parameters).toBeUndefined();
  });
});

describe("mention aliases (US-007)", () => {
  const mention = (text: string, from = ALICE) => {
    const handle = /^@\w+/.exec(text)?.[0] ?? "";
    return messageUpdate({ chatId: CLUB_A, from, text, entities: [{ type: "mention", offset: 0, length: handle.length }] });
  };

  it("treats '@bot add <url>' exactly like /book_add <url>", async () => {
    const viaCommand = botFixture();
    const viaMention = botFixture();
    const command = messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/books/123" });
    const alias = mention("@book_club_test_bot add https://example.com/books/123");
    alias.message!.message_id = command.message!.message_id;
    await viaCommand.bot.handleUpdate(command);
    await viaMention.bot.handleUpdate(alias);
    await viaCommand.settle();
    await viaMention.settle();

    expect(viaMention.books.books).toEqual(viaCommand.books.books);
    expect(viaMention.calls).toEqual(viaCommand.calls);
  });

  it("matches the bot's username case-insensitively", async () => {
    const { bot, books } = botFixture();
    await bot.handleUpdate(mention("@Book_Club_Test_Bot ADD https://example.com/books/1"));
    expect(books.books).toHaveLength(1);
  });

  it("accepts a text mention of the bot", async () => {
    const { bot, books } = botFixture();
    await bot.handleUpdate(
      messageUpdate({
        chatId: CLUB_A,
        from: ALICE,
        text: "Book Club add https://example.com/books/1",
        entities: [{ type: "text_mention", offset: 0, length: 9, user: TEST_BOT_INFO }],
      }),
    );
    expect(books.books).toHaveLength(1);
  });

  it("treats '@bot remove' like /book_remove", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/x" }));
    calls.length = 0;
    await bot.handleUpdate(mention("@book_club_test_bot remove"));
    expect(callsOf(calls, "sendMessage")[0]?.payload.reply_markup).toBeDefined();
  });

  it.each(["@book_club_test_bot something-unknown", "@book_club_test_bot"])("lists the commands for %j", async (text) => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(mention(text));
    expect(lastText(calls)).toContain("/book_add");
    expect(lastText(calls)).toContain("/book_remove");
  });

  it("ignores messages mentioning someone else", async () => {
    const { bot, calls, books } = botFixture();
    await bot.handleUpdate(mention("@someone_else add https://example.com/books/1"));
    expect(books.books).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("refusing groups a Bot operator didn't add the bot to (004 US-003)", () => {
  const notice = (calls: { method: string; payload: Record<string, unknown> }[]) =>
    String(callsOf(calls, "sendMessage")[0]?.payload.text ?? "");

  it("posts the private-bot notice and leaves when someone who isn't a Bot operator adds the bot", async () => {
    const { bot, calls, authorizations, books, members } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "left", newStatus: "member" }));

    expect(calls.map((call) => call.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(calls[0]?.payload.chat_id).toBe(CLUB_A);
    expect(notice(calls)).toContain("private");
    expect(notice(calls)).not.toContain(ALICE.first_name);
    expect(calls[1]?.payload.chat_id).toBe(CLUB_A);
    expect(authorizations.byClub.size).toBe(0);
    expect(books.books).toEqual([]);
    expect(members.members.size).toBe(0);
  });

  it("refuses a non-operator re-adding the bot to a Club it was removed from", async () => {
    const { bot, calls, authorizations } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: ALICE, oldStatus: "left", newStatus: "member" }));
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "member", newStatus: "kicked" }));
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_A, from: BOB, oldStatus: "kicked", newStatus: "member" }));

    expect(calls.map((call) => call.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(authorizations.byClub.size).toBe(0);
  });

  const mentionOf = (text: string) =>
    messageUpdate({ chatId: CLUB_A, from: BOB, text, entities: [{ type: "mention", offset: 0, length: "@book_club_test_bot".length }] });

  it.each([
    ["a command", messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/book" })],
    ["/book_remove", messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_remove" })],
    ["a command for no feature", messageUpdate({ chatId: CLUB_A, from: BOB, text: "/start" })],
    ["a mention", mentionOf("@book_club_test_bot add https://example.com/book")],
    ["a reply to the bot", messageUpdate({ chatId: CLUB_A, from: BOB, text: "Dune — Frank Herbert", replyTo: { message_id: 1, from: TEST_BOT_INFO } })],
  ])("answers %s from a group that isn't authorized with the notice and leaves, without running it", async (_kind, update) => {
    const { bot, calls, books, members, settle } = botFixture({ authorizedClubs: [CLUB_B] });
    await bot.handleUpdate(update);
    await settle();

    expect(calls.map((call) => call.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(notice(calls)).toContain("private");
    expect(books.books).toEqual([]);
    expect(members.members.size).toBe(0);
  });

  it("answers a button tap from a group that isn't authorized, runs nothing and leaves, keeping the group's data", async () => {
    const { bot, calls, books } = botFixture({ authorizedClubs: [] });
    await books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "old", canonicalUrl: "https://example.com/old", addedBy: toMemberId(BOB.id), addedAt: new Date(0) });

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rm:old" }));

    expect(calls.map((call) => call.method)).toEqual(["answerCallbackQuery", "sendMessage", "leaveChat"]);
    expect(books.books.map((book) => book.id)).toEqual(["old"]);
  });

  it("still leaves when it can't post the notice (EDGE-001)", async () => {
    const { bot, calls, failingApiMethods } = botFixture({ authorizedClubs: [] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    failingApiMethods.add("sendMessage");
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/book" }));
    expect(calls.map((call) => call.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(warn).toHaveBeenCalledWith("Refusing a group: posting the notice failed", expect.anything());
    warn.mockRestore();
  });

  it.each(["leaveChat", "answerCallbackQuery"])("doesn't fail the update when %s fails", async (method) => {
    const { bot, calls, failingApiMethods } = botFixture({ authorizedClubs: [] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    failingApiMethods.add(method);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rm:x" }));
    await bot.handleUpdate(botMembershipUpdate({ chatId: CLUB_B, from: BOB, oldStatus: "left", newStatus: "member" }));
    expect(callsOf(calls, "leaveChat")).toHaveLength(2);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("lets supergroup migrations through, so a Club is never refused while it moves", async () => {
    const { bot, calls, authorizations } = botFixture();
    await bot.handleUpdate({
      update_id: 80,
      message: { message_id: 1, date: 0, chat: { id: -100888, type: "supergroup", title: "Club" }, from: ALICE, migrate_from_chat_id: CLUB_A },
    } as Update);
    await bot.handleUpdate({
      update_id: 81,
      message: { message_id: 9, date: 0, chat: { id: -999, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: -100999 },
    } as Update);

    expect(calls).toEqual([]);
    expect(authorizations.byClub.has(toClubId(-100888))).toBe(true);
  });

  it("ignores other service messages, like the bot joining, so it never races the authorization", async () => {
    const { bot, calls } = botFixture({ authorizedClubs: [] });
    await bot.handleUpdate({
      update_id: 82,
      message: { message_id: 2, date: 0, chat: { id: CLUB_A, type: "supergroup", title: "Club" }, from: ALICE, new_chat_members: [TEST_BOT_INFO] },
    } as Update);
    expect(calls).toEqual([]);
  });

  it("keeps working in an authorized Club", async () => {
    const { bot, calls, books } = botFixture({ authorizedClubs: [CLUB_A] });
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_add https://example.com/book" }));
    expect(books.books).toHaveLength(1);
    expect(callsOf(calls, "leaveChat")).toEqual([]);
  });
});

describe("/book_shelf (005 US-001)", () => {
  /** Adds `count` Books to the Club, book 1 added first, with title "Book <n>" unless `untitled`. */
  async function seed(fixture: ReturnType<typeof botFixture>, count: number, { clubId = CLUB_A, addedBy = ALICE.id, from = 1 } = {}) {
    for (let n = from; n < from + count; n++) {
      await fixture.books.addIfAbsent({
        clubId: toClubId(clubId),
        id: `b${clubId}-${n}`,
        canonicalUrl: `https://example.com/${clubId}/${n}`,
        addedBy: toMemberId(addedBy),
        addedAt: new Date(n * 1000),
      });
      await fixture.books.saveMetadata(toClubId(clubId), `b${clubId}-${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
  }

  it("lists the 10 most recently added Books, newest first, with the total and the page", async () => {
    const fixture = botFixture();
    await seed(fixture, 23);
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_shelf" }));

    const [reply] = callsOf(fixture.calls, "sendMessage");
    expect(reply?.payload).toMatchObject({ chat_id: CLUB_A, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    const text = String(reply?.payload.text);
    expect(text).toContain("23 books");
    expect(text).toContain("page 1 of 3");
    const titles = [...text.matchAll(/Book (\d+)/g)].map((match) => Number(match[1]));
    expect(titles).toEqual([23, 22, 21, 20, 19, 18, 17, 16, 15, 14]);
  });

  it("links each title to the Book's canonical URL and shows its author", async () => {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "dune", canonicalUrl: "https://example.com/dune", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
    await fixture.books.saveMetadata(toClubId(CLUB_A), "dune", { title: "Dune", author: "Frank Herbert", coverUrl: null, isbn: null }, "extracted");
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    expect(lastText(fixture.calls)).toContain('<a href="https://example.com/dune">Dune</a> — Frank Herbert');
    expect(lastText(fixture.calls)).toContain("1 book");
  });

  it("shows a Book without a title by its link label", async () => {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "x", canonicalUrl: "https://www.example.com/books/x", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    expect(lastText(fixture.calls)).toContain('<a href="https://www.example.com/books/x">example.com/books/x</a>');
  });

  it("displays titles, authors and links literally", async () => {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "h", canonicalUrl: 'https://example.com/a?b="c"&d', addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
    await fixture.books.saveMetadata(toClubId(CLUB_A), "h", { title: "<b>Hack</b>", author: "A & B", coverUrl: null, isbn: null }, "extracted");
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    const text = lastText(fixture.calls);
    expect(text).toContain('<a href="https://example.com/a?b=&quot;c&quot;&amp;d">&lt;b&gt;Hack&lt;/b&gt;</a> — A &amp; B');
  });

  it("keeps a full page of very long titles within Telegram's message limit", async () => {
    const fixture = botFixture();
    for (let n = 1; n <= 10; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `l${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), `l${n}`, { title: "T".repeat(256), author: "A".repeat(200), coverUrl: null, isbn: null }, "extracted");
    }
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    const visible = lastText(fixture.calls).replace(/<[^>]+>/g, "");
    expect(visible.length).toBeLessThanOrEqual(4096);
    expect(visible).toContain("…");
  });

  it("suggests /book_add when the Club has no Books", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    expect(lastText(fixture.calls)).toContain("/book_add");
    expect(callsOf(fixture.calls, "sendMessage")[0]?.payload.reply_markup).toBeUndefined();
  });

  it("never lists Books of another Club", async () => {
    const fixture = botFixture();
    await seed(fixture, 2);
    await seed(fixture, 3, { clubId: CLUB_B, from: 50 });
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    const text = lastText(fixture.calls);
    expect(text).toContain("2 books");
    expect(text).not.toMatch(/Book 5\d/);
  });
});

describe("/book_shelf paging (005 US-002)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const titlesIn = (text: string) => [...text.matchAll(/>Book (\d+)</g)].map((match) => Number(match[1]));

  async function clubWithBooks(count: number) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `p${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), `p${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  it("offers only a next button on the first page", async () => {
    const { bot, calls } = await clubWithBooks(23);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    expect(keyboardOf(callsOf(calls, "sendMessage")[0])[0]).toEqual([{ text: "Next »", callback_data: "sh:a:1" }]);
  });

  it("edits the message to the requested page, for any Member who taps", async () => {
    const { bot, calls } = await clubWithBooks(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:a:1" }));

    const [edit] = callsOf(calls, "editMessageText");
    expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, message_id: 4000, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    expect(String(edit?.payload.text)).toContain("page 2 of 3");
    expect(String(edit?.payload.text)).toContain("11. ");
    expect(titlesIn(String(edit?.payload.text))).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
    expect(keyboardOf(edit)[0]).toEqual([
      { text: "« Previous", callback_data: "sh:a:0" },
      { text: "Next »", callback_data: "sh:a:2" },
    ]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("offers only a previous button on the last page", async () => {
    const { bot, calls } = await clubWithBooks(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:2" }));

    const [edit] = callsOf(calls, "editMessageText");
    expect(titlesIn(String(edit?.payload.text))).toEqual([3, 2, 1]);
    expect(keyboardOf(edit)[0]).toEqual([{ text: "« Previous", callback_data: "sh:a:1" }]);
  });

  it("has no paging buttons when every Book fits on one page", async () => {
    const { bot, calls } = await clubWithBooks(10);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    const buttons = keyboardOf(callsOf(calls, "sendMessage")[0]).flat().map((button) => button.text);
    expect(buttons.filter((text) => text.includes("Previous") || text.includes("Next"))).toEqual([]);
  });

  it("shows the last existing page, with fresh totals, when Books were removed since", async () => {
    const fixture = await clubWithBooks(23);
    for (let n = 1; n <= 8; n++) await fixture.books.remove(toClubId(CLUB_A), `p${n}`);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:2" }));

    const text = String(callsOf(fixture.calls, "editMessageText")[0]?.payload.text);
    expect(text).toContain("15 books");
    expect(text).toContain("page 2 of 2");
    expect(titlesIn(text)).toEqual([13, 12, 11, 10, 9]);
  });

  it("says the Club has no Books when they were all removed since", async () => {
    const fixture = await clubWithBooks(1);
    await fixture.books.remove(toClubId(CLUB_A), "p1");
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:0" }));

    const [edit] = callsOf(fixture.calls, "editMessageText");
    expect(String(edit?.payload.text)).toContain("/book_add");
    expect(keyboardOf(edit)).toEqual([]);
  });

  it("only shows the Books of the Club where the button was tapped", async () => {
    const { bot, calls } = await clubWithBooks(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: ALICE, data: "sh:a:1" }));

    expect(String(callsOf(calls, "editMessageText")[0]?.payload.text)).toContain("/book_add");
  });

  it("treats an edit that changes nothing as done", async () => {
    const fixture = await clubWithBooks(23);
    fixture.bot.api.config.use(async (prev, method, payload, signal) =>
      method === "editMessageText"
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ({ ok: false, error_code: 400, description: "Bad Request: message is not modified" } as any)
        : prev(method, payload, signal),
    );
    await expect(fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:1" }))).resolves.toBeUndefined();
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });
});

describe("/book_shelf mine (005 US-003)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const titlesIn = (text: string) => [...text.matchAll(/>Book (\d+)</g)].map((match) => Number(match[1]));

  /** Books 1..count in CLUB_A; Alice added those in `alices`, Bob the rest. Both are in the member directory. */
  async function club(count: number, alices: (n: number) => boolean) {
    const fixture = botFixture();
    await fixture.members.record({ id: toMemberId(ALICE.id), displayName: "Alice" });
    await fixture.members.record({ id: toMemberId(BOB.id), displayName: "Bob" });
    for (let n = 1; n <= count; n++) {
      const addedBy = toMemberId(alices(n) ? ALICE.id : BOB.id);
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `m${n}`, canonicalUrl: `https://example.com/${n}`, addedBy, addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), `m${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  it("lists only the requester's Books, newest first, under their name", async () => {
    const { bot, calls } = await club(15, (n) => n % 4 === 0);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine" }));

    const text = lastText(calls);
    expect(text).toContain("Books added by Alice");
    expect(text).toContain("3 books");
    expect(titlesIn(text)).toEqual([12, 8, 4]);
  });

  it("accepts the argument in any case, and lists all Books for any other argument", async () => {
    const { bot, calls } = await club(3, (n) => n === 1);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf MINE" }));
    expect(titlesIn(lastText(calls))).toEqual([1]);

    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf everything" }));
    expect(lastText(calls)).toContain("Books in this club");
    expect(titlesIn(lastText(calls))).toEqual([3, 2, 1]);
  });

  it("keeps showing the same Member's Books when someone else turns the page", async () => {
    const { bot, calls } = await club(14, (n) => n !== 1 && n !== 2);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine" }));
    const next = keyboardOf(callsOf(calls, "sendMessage")[0]).flat().find((button) => button.text.includes("Next"));
    expect(next?.callback_data).toBe(`sh:m:${ALICE.id}:1`);

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: next!.callback_data }));
    const text = String(callsOf(calls, "editMessageText")[0]?.payload.text);
    expect(text).toContain("Books added by Alice");
    expect(text).toContain("page 2 of 2");
    expect(titlesIn(text)).toEqual([4, 3]);
    expect(keyboardOf(callsOf(calls, "editMessageText")[0])[0]).toEqual([{ text: "« Previous", callback_data: `sh:m:${ALICE.id}:0` }]);
  });

  it("says the Member hasn't added any Books", async () => {
    const { bot, calls } = await club(2, () => false);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine" }));
    expect(lastText(calls)).toContain("Alice hasn't added any books to this club yet");
  });

  it("names the requester even before they are in the member directory", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: { ...BOB, first_name: "Bo<b>" }, text: "/book_shelf mine" }));
    expect(lastText(fixture.calls)).toContain("Bo&lt;b&gt; hasn't added any books");
  });

  it("only lists the Member's Books of this Club", async () => {
    const fixture = await club(2, () => true);
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_B), id: "elsewhere", canonicalUrl: "https://example.com/elsewhere", addedBy: toMemberId(ALICE.id), addedAt: new Date(99_000) });
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine" }));

    expect(lastText(fixture.calls)).toContain("2 books");
    expect(lastText(fixture.calls)).not.toContain("elsewhere");
  });
});

describe("/book_shelf All | Mine toggle (005 US-004)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const titlesIn = (text: string) => [...text.matchAll(/>Book (\d+)</g)].map((match) => Number(match[1]));
  const lastEdit = (calls: ReturnType<typeof botFixture>["calls"]) => callsOf(calls, "editMessageText").at(-1);

  /** Books 1..count in CLUB_A: Alice added the odd ones, Bob the even ones. */
  async function club(count: number) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      const addedBy = toMemberId(n % 2 === 1 ? ALICE.id : BOB.id);
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `t${n}`, canonicalUrl: `https://example.com/${n}`, addedBy, addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), `t${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  it("puts the toggle below the paging buttons, marking the list shown", async () => {
    const { bot, calls } = await club(23);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));
    expect(keyboardOf(callsOf(calls, "sendMessage")[0])).toEqual([
      [{ text: "Next »", callback_data: "sh:a:1" }],
      [
        { text: "✓ All books", callback_data: "sh:a:0" },
        { text: "My books", callback_data: "sh:me" },
      ],
      [
        { text: "Reading now", callback_data: "sh:r:0" },
        { text: "History", callback_data: "sh:h:0" },
      ],
      [{ text: "Recommended", callback_data: "sh:s:0" }],
    ]);

    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine" }));
    expect(keyboardOf(callsOf(calls, "sendMessage")[1])).toEqual([
      [{ text: "Next »", callback_data: `sh:m:${ALICE.id}:1` }],
      [
        { text: "All books", callback_data: "sh:a:0" },
        { text: "✓ My books", callback_data: "sh:me" },
      ],
      [
        { text: "Reading now", callback_data: "sh:r:0" },
        { text: "History", callback_data: "sh:h:0" },
      ],
      [{ text: "Recommended", callback_data: "sh:s:0" }],
    ]);
  });

  it("shows the toggle on a single page too", async () => {
    const { bot, calls } = await club(3);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));
    expect(keyboardOf(callsOf(calls, "sendMessage")[0]).map((row) => row.map((button) => button.callback_data))).toEqual([
      ["sh:a:0", "sh:me"],
      ["sh:r:0", "sh:h:0"],
      ["sh:s:0"],
    ]);
  });

  it("'My books' shows the tapper's Books from page 1, whoever's list was shown", async () => {
    const { bot, calls } = await club(30);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:me" }));
    expect(String(lastEdit(calls)?.payload.text)).toContain("Books added by Bob");
    expect(String(lastEdit(calls)?.payload.text)).toContain("page 1 of 2");
    expect(titlesIn(String(lastEdit(calls)?.payload.text))).toEqual([30, 28, 26, 24, 22, 20, 18, 16, 14, 12]);

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:me" }));
    expect(String(lastEdit(calls)?.payload.text)).toContain("Books added by Alice");
    expect(titlesIn(String(lastEdit(calls)?.payload.text))[0]).toBe(29);
  });

  it("'All books' shows all the Club's Books from page 1", async () => {
    const { bot, calls } = await club(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:a:0" }));
    expect(String(lastEdit(calls)?.payload.text)).toContain("Books in this club");
    expect(titlesIn(String(lastEdit(calls)?.payload.text))[0]).toBe(23);
  });

  it("keeps the toggle when the tapper hasn't added any Books, so they can switch back", async () => {
    const fixture = await club(2);
    const marta = { id: 303, is_bot: false, first_name: "Marta" };
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: marta, data: "sh:me" }));

    const edit = lastEdit(fixture.calls);
    expect(String(edit?.payload.text)).toContain("Marta hasn't added any books");
    expect(keyboardOf(edit)).toEqual([
      [
        { text: "All books", callback_data: "sh:a:0" },
        { text: "✓ My books", callback_data: "sh:me" },
      ],
      [
        { text: "Reading now", callback_data: "sh:r:0" },
        { text: "History", callback_data: "sh:h:0" },
      ],
      [{ text: "Recommended", callback_data: "sh:s:0" }],
    ]);
  });

  it("has no toggle when the Club has no Books", async () => {
    const { bot, calls } = botFixture();
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));
    expect(keyboardOf(callsOf(calls, "sendMessage")[0])).toEqual([]);
  });
});

describe("/book_reading (002 US-001)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

  /** Adds `count` Books to the Club, book 1 added first, titled "Book <n>". */
  async function seed(fixture: ReturnType<typeof botFixture>, count: number, clubId = CLUB_A) {
    for (let n = 1; n <= count; n++) {
      const id = `b${clubId}-${n}`;
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: `https://example.com/${clubId}/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(clubId), id, { title: `Book ${n}`, author: n === 1 ? "Ann <Lee>" : null, coverUrl: null, isbn: null }, "extracted");
    }
  }

  const readingsOf = (fixture: ReturnType<typeof botFixture>) =>
    fixture.readings.readings.map(({ clubId, memberId, bookId, status }) => ({ clubId, memberId, bookId, status }));

  it("offers the Club's Books, newest first, as buttons that set 'reading'", async () => {
    const fixture = botFixture();
    await seed(fixture, 2);
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_reading" }));

    const [prompt] = callsOf(fixture.calls, "sendMessage");
    expect(String(prompt?.payload.text)).toContain("Which book are you reading?");
    expect(keyboardOf(prompt).flat()).toEqual([
      { text: "Book 2", callback_data: `rd:r:b${CLUB_A}-2` },
      { text: "Book 1 — Ann <Lee>", callback_data: `rd:r:b${CLUB_A}-1` },
    ]);
  });

  it("shows a Book without a title by its link label", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_add https://example.com/books/42" }));
    await fixture.settle();
    fixture.calls.length = 0;
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_reading" }));
    expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0]).flat()[0]?.text).toBe("example.com/books/42");
  });

  it("sets 'reading' for the Member who taps and confirms in the group, keeping the keyboard", async () => {
    const fixture = botFixture();
    await seed(fixture, 2);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-1` }));

    expect(readingsOf(fixture)).toEqual([{ clubId: CLUB_A, memberId: BOB.id, bookId: `b${CLUB_A}-1`, status: "reading" }]);
    const [confirmation] = callsOf(fixture.calls, "sendMessage");
    expect(confirmation?.payload).toMatchObject({ chat_id: CLUB_A, parse_mode: "HTML" });
    expect(String(confirmation?.payload.text)).toBe("📖 Bob is reading <b>Book 1 — Ann &lt;Lee&gt;</b>.");
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
    expect(callsOf(fixture.calls, "editMessageText")).toEqual([]);
    expect(callsOf(fixture.calls, "editMessageReplyMarkup")).toEqual([]);
  });

  it("sets the status for each Member who taps the same keyboard", async () => {
    const fixture = botFixture();
    await seed(fixture, 2);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rd:r:b${CLUB_A}-2` }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-2` }));

    expect(readingsOf(fixture)).toEqual([
      { clubId: CLUB_A, memberId: ALICE.id, bookId: `b${CLUB_A}-2`, status: "reading" },
      { clubId: CLUB_A, memberId: BOB.id, bookId: `b${CLUB_A}-2`, status: "reading" },
    ]);
  });

  it("escapes the Member's name in the confirmation", async () => {
    const fixture = botFixture();
    await seed(fixture, 1);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: { ...BOB, first_name: "<b>Bob</b>", last_name: "&" }, data: `rd:r:b${CLUB_A}-1` }));
    expect(lastText(fixture.calls)).toContain("&lt;b&gt;Bob&lt;/b&gt; &amp; is reading");
  });

  it("keeps a single Reading when the same tap is delivered twice", async () => {
    const fixture = botFixture();
    await seed(fixture, 1);
    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-1` });
    await fixture.bot.handleUpdate(tap);
    await fixture.bot.handleUpdate(tap);
    expect(readingsOf(fixture)).toHaveLength(1);
  });

  it("pages the keyboard for any Member, editing only its buttons", async () => {
    const fixture = botFixture();
    await seed(fixture, 12);
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_reading" }));
    const firstPage = keyboardOf(callsOf(fixture.calls, "sendMessage")[0]);
    const bookButtons = (keyboard: Keyboard) => keyboard.flat().filter((button) => button.callback_data.startsWith("rd:"));
    expect(bookButtons(firstPage)).toHaveLength(10);
    const next = firstPage.flat().find((button) => button.text.includes("Next"));
    expect(next?.callback_data).toBe("rdp:r:1");

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdp:r:1" }));
    const secondPage = keyboardOf(callsOf(fixture.calls, "editMessageReplyMarkup")[0]);
    expect(bookButtons(secondPage).map((button) => button.text)).toEqual(["Book 2", "Book 1 — Ann <Lee>"]);
    expect(secondPage.flat().find((button) => button.text.includes("Previous"))?.callback_data).toBe("rdp:r:0");
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("says the Club has no Books when they were all removed before a page is turned", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdp:r:1" }));
    expect(String(callsOf(fixture.calls, "editMessageText")[0]?.payload.text)).toContain("/book_add");
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("suggests /book_add when the Club has no Books", async () => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_reading" }));
    expect(lastText(fixture.calls)).toContain("/book_add");
    expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0])).toEqual([]);
  });

  it("creates nothing and says the Book no longer exists when it was removed", async () => {
    const fixture = botFixture();
    await seed(fixture, 1);
    await fixture.books.remove(toClubId(CLUB_A), `b${CLUB_A}-1`);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-1` }));

    expect(readingsOf(fixture)).toEqual([]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toContain("no longer exists");
  });

  it("never sets a status on a Book of another Club, whatever the button says", async () => {
    const fixture = botFixture();
    await seed(fixture, 1, CLUB_B);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_B}-1` }));
    expect(readingsOf(fixture)).toEqual([]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toContain("no longer exists");
  });

  it("removes a Book's Readings when the Book is removed", async () => {
    const fixture = botFixture();
    await seed(fixture, 2);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-1` }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-2` }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rm:b${CLUB_A}-1` }));
    expect(readingsOf(fixture).map((reading) => reading.bookId)).toEqual([`b${CLUB_A}-2`]);
  });

  it("keeps the Club's Readings across a supergroup migration", async () => {
    const fixture = botFixture();
    await seed(fixture, 1);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rd:r:b${CLUB_A}-1` }));
    await fixture.bot.handleUpdate({
      update_id: 79,
      message: { message_id: 9, date: 0, chat: { id: CLUB_A, type: "group", title: "Club" }, from: ALICE, migrate_to_chat_id: -100778 },
    } as Update);
    expect(readingsOf(fixture)).toEqual([{ clubId: -100778, memberId: BOB.id, bookId: `b${CLUB_A}-1`, status: "reading" }]);
  });
});

describe("/book_want, /book_done, /book_abandon (002 US-002)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

  async function clubWithBooks(count = 1) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `b${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), `b${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  /** Runs `command` as `from` and taps Book `bookId` on the keyboard it shows. */
  async function pick(fixture: ReturnType<typeof botFixture>, command: string, bookId = "b1", from = BOB) {
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from, text: command }));
    const button = keyboardOf(callsOf(fixture.calls, "sendMessage").at(-1)).flat().find((b) => b.callback_data.endsWith(`:${bookId}`));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from, data: button!.callback_data }));
  }

  const statuses = (fixture: ReturnType<typeof botFixture>) => fixture.readings.readings.map((r) => `${r.memberId}:${r.bookId}:${r.status}`);

  it.each([
    ["/book_want", "Which book do you want to read?", "want_to_read", "🔖 Bob wants to read <b>Book 1</b>."],
    ["/book_done", "Which book did you finish?", "finished", "✅ Bob finished <b>Book 1</b>."],
    ["/book_abandon", "Which book did you abandon?", "abandoned", "💤 Bob abandoned <b>Book 1</b>."],
  ])("%s asks for a Book and sets the status of the Member who taps it, with a confirmation", async (command, prompt, status, confirmation) => {
    const fixture = await clubWithBooks();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: command }));
    expect(lastText(fixture.calls)).toBe(prompt);

    await pick(fixture, command);
    expect(statuses(fixture)).toEqual([`${BOB.id}:b1:${status}`]);
    expect(lastText(fixture.calls)).toBe(confirmation);
  });

  it("replaces 'reading' with 'finished', keeping a single Reading", async () => {
    const fixture = await clubWithBooks();
    await pick(fixture, "/book_reading");
    await pick(fixture, "/book_done");
    expect(statuses(fixture)).toEqual([`${BOB.id}:b1:finished`]);
  });

  it("replaces 'finished' with 'abandoned'", async () => {
    const fixture = await clubWithBooks();
    await pick(fixture, "/book_done");
    await pick(fixture, "/book_abandon");
    expect(statuses(fixture)).toEqual([`${BOB.id}:b1:abandoned`]);
  });

  it.each(["/book_want", "/book_done", "/book_abandon"])("%s suggests /book_add when the Club has no Books", async (command) => {
    const fixture = botFixture();
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: command }));
    expect(lastText(fixture.calls)).toContain("/book_add");
    expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0])).toEqual([]);
  });

  it("keeps setting 'finished' on every page of a /book_done keyboard", async () => {
    const fixture = await clubWithBooks(12);
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_done" }));
    const next = keyboardOf(callsOf(fixture.calls, "sendMessage")[0]).flat().find((button) => button.text.includes("Next"));
    expect(next?.callback_data).toBe("rdp:f:1");

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: next!.callback_data }));
    const secondPage = keyboardOf(callsOf(fixture.calls, "editMessageReplyMarkup")[0]).flat();
    expect(secondPage.map((button) => button.callback_data)).toEqual(["rd:f:b2", "rd:f:b1", "rdp:f:0"]);
  });
});

describe("private status keyboards (006 US-002)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const edits = (calls: ReturnType<typeof botFixture>["calls"]) => calls.filter((call) => call.method.startsWith("edit"));

  /** Books 1..count in the Club, book 1 added first. */
  async function club(count: number, clubId = CLUB_A) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id: `s${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(clubId), `s${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  it.each([
    ["/book_want", "w"],
    ["/book_reading", "r"],
    ["/book_done", "f"],
    ["/book_abandon", "a"],
  ])("answers an ephemeral %s with the Book keyboard, privately", async (command, code) => {
    const { bot, calls } = await club(2);
    const update = messageUpdate({ chatId: CLUB_A, from: BOB, text: command, ephemeral: true });
    await bot.handleUpdate(update);

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject({
      chat_id: CLUB_A,
      reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: BOB.id },
    });
    expect(keyboardOf(calls[0]).flat().map((button) => button.callback_data)).toEqual([`rd:${code}:s2`, `rd:${code}:s1`]);
  });

  it("tells only the requester to use /book_add when the Club has no Books", async () => {
    const { bot, calls } = await club(0);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_want", ephemeral: true }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(String(reply?.payload.text)).toContain("/book_add");
    expect(reply?.payload.ephemeral_message_parameters).toEqual({ receiver_user_id: ALICE.id });
  });

  it("sets the status from an ephemeral keyboard, announces it publicly and leaves the keyboard open", async () => {
    const fixture = await club(2);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:r:s1", ephemeralMessageId: 61 }));

    expect(fixture.readings.readings.map((r) => `${r.memberId}:${r.bookId}:${r.status}`)).toEqual([`${BOB.id}:s1:reading`]);
    const [confirmation] = callsOf(fixture.calls, "sendMessage");
    expect(confirmation?.payload).toMatchObject({ chat_id: CLUB_A, text: "📖 Bob is reading <b>Book 1</b>." });
    expect(confirmation?.payload.reply_parameters).toBeUndefined();
    expect(confirmation?.payload.ephemeral_message_parameters).toBeUndefined();
    expect(keyboardOf(confirmation)).toEqual([[{ text: "Clear my status", callback_data: "rdc:s1" }]]);
    expect(edits(fixture.calls)).toEqual([]);
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("turns the page of an ephemeral keyboard by editing its buttons for the tapper only", async () => {
    const { bot, calls } = await club(12);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdp:r:1", ephemeralMessageId: 62 }));

    expect(edits(calls).map((call) => call.method)).toEqual(["editEphemeralMessageReplyMarkup"]);
    const [edit] = calls.filter((call) => call.method === "editEphemeralMessageReplyMarkup");
    expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: BOB.id, ephemeral_message_id: 62 });
    expect(keyboardOf(edit).flat().map((button) => button.callback_data)).toEqual(["rd:r:s2", "rd:r:s1", "rdp:r:0"]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("says privately that the Club has no Books when they were all removed before a page is turned", async () => {
    const { bot, calls } = await club(0);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdp:r:1", ephemeralMessageId: 63 }));

    expect(edits(calls).map((call) => call.method)).toEqual(["editEphemeralMessageText"]);
    expect(calls[0]?.payload).toMatchObject({ receiver_user_id: BOB.id, ephemeral_message_id: 63 });
    expect(String(calls[0]?.payload.text)).toContain("/book_add");
  });

  it("only lists Books of the Club where the ephemeral keyboard was tapped", async () => {
    const { bot, calls } = await club(12, CLUB_B);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdp:r:1", ephemeralMessageId: 64 }));

    expect(edits(calls).map((call) => call.method)).toEqual(["editEphemeralMessageText"]);
    expect(calls[0]?.payload.chat_id).toBe(CLUB_A);
  });

  it("keeps showing the shared public keyboard for a status command sent as a normal message", async () => {
    const { bot, calls } = await club(2);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_reading" }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(reply?.payload.reply_parameters).toBeUndefined();
    expect(reply?.payload.ephemeral_message_parameters).toBeUndefined();
  });
});

describe("Clear my status (002 US-003)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

  async function clubWithBook() {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "b1", canonicalUrl: "https://example.com/1", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
    await fixture.books.saveMetadata(toClubId(CLUB_A), "b1", { title: "Book <1>", author: null, coverUrl: null, isbn: null }, "extracted");
    return fixture;
  }

  const statuses = (fixture: ReturnType<typeof botFixture>) => fixture.readings.readings.map((r) => `${r.memberId}:${r.bookId}:${r.status}`);

  it("puts a 'Clear my status' button on every status confirmation", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:w:b1" }));
    expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0])).toEqual([[{ text: "Clear my status", callback_data: "rdc:b1" }]]);
  });

  it("clears the tapper's Reading and confirms only to them, as an ephemeral reply to the tap (006 US-003)", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:r:b1" }));
    fixture.calls.length = 0;

    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdc:b1" });
    await fixture.bot.handleUpdate(tap);

    expect(statuses(fixture)).toEqual([]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["sendMessage", "answerCallbackQuery"]);
    const [confirmation] = fixture.calls;
    expect(confirmation?.payload).toMatchObject({
      parse_mode: "HTML",
      text: "↩️ You cleared your status on <b>Book &lt;1&gt;</b>.",
      ephemeral_message_parameters: { callback_query_id: tap.callback_query?.id },
    });
    expect(confirmation?.payload.ephemeral_message_parameters).not.toHaveProperty("receiver_user_id");
    expect(confirmation?.payload.reply_markup).toBeUndefined();
  });

  it("clears only the Reading of the Member who taps, whoever's confirmation it is, and confirms only to them", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rd:r:b1" }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:f:b1" }));
    fixture.calls.length = 0;

    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdc:b1", messageId: 4321 });
    await fixture.bot.handleUpdate(tap);

    expect(statuses(fixture)).toEqual([`${ALICE.id}:b1:reading`]);
    expect(callsOf(fixture.calls, "sendMessage")[0]?.payload.ephemeral_message_parameters).toEqual({ callback_query_id: tap.callback_query?.id });
  });

  it("only tells a Member without a Reading on the Book that they had none", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rd:r:b1" }));
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdc:b1" }));

    expect(statuses(fixture)).toEqual([`${ALICE.id}:b1:reading`]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toBe("You have no status on Book <1>.");
  });

  it("says the Book no longer exists when it was removed", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:r:b1" }));
    await fixture.books.remove(toClubId(CLUB_A), "b1");
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdc:b1" }));

    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toContain("no longer exists");
  });

  it("handles the same clear tap delivered twice without failing", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:r:b1" }));
    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rdc:b1" });
    await fixture.bot.handleUpdate(tap);
    await fixture.bot.handleUpdate(tap);
    expect(statuses(fixture)).toEqual([]);
  });

  it("never clears a Reading in another Club, whatever the button says", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rd:r:b1" }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: BOB, data: "rdc:b1" }));
    expect(statuses(fixture)).toEqual([`${BOB.id}:b1:reading`]);
  });
});

describe("private Shelf (003 US-001)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const titlesIn = (text: string) => [...text.matchAll(/>Book (\d+)</g)].map((match) => Number(match[1]));
  const publicEdits = (calls: ReturnType<typeof botFixture>["calls"]) =>
    calls.filter((call) => call.method === "editMessageText" || call.method === "editMessageReplyMarkup");

  /** Books 1..count in CLUB_A: Alice added the odd ones, Bob the even ones. */
  async function club(count: number, clubId = CLUB_A) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      const addedBy = toMemberId(n % 2 === 1 ? ALICE.id : BOB.id);
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id: `e${n}`, canonicalUrl: `https://example.com/${n}`, addedBy, addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(clubId), `e${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  it("answers an ephemeral /book_shelf with an ephemeral reply to the sender only", async () => {
    const { bot, calls } = await club(23);
    const update = messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_shelf", ephemeral: true });
    await bot.handleUpdate(update);

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    const [reply] = calls;
    expect(reply?.payload).toMatchObject({
      chat_id: CLUB_A,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: BOB.id },
    });
    expect(String(reply?.payload.text)).toContain("page 1 of 3");
    expect(titlesIn(String(reply?.payload.text))[0]).toBe(23);
    expect(keyboardOf(reply)[0]).toEqual([{ text: "Next »", callback_data: "sh:a:1" }]);
  });

  it("answers an ephemeral /book_shelf mine with the sender's Books, privately", async () => {
    const { bot, calls } = await club(5);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf mine", ephemeral: true }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(reply?.payload.ephemeral_message_parameters).toEqual({ receiver_user_id: ALICE.id });
    expect(titlesIn(String(reply?.payload.text))).toEqual([5, 3, 1]);
  });

  it("edits an ephemeral Shelf for the tapper when they turn its page, and nothing public", async () => {
    const { bot, calls } = await club(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:1", ephemeralMessageId: 77 }));

    expect(publicEdits(calls)).toEqual([]);
    expect(callsOf(calls, "sendMessage")).toEqual([]);
    const [edit] = callsOf(calls, "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({
      chat_id: CLUB_A,
      receiver_user_id: ALICE.id,
      ephemeral_message_id: 77,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    expect(String(edit?.payload.text)).toContain("page 2 of 3");
    expect(titlesIn(String(edit?.payload.text))).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("shows the tapper's Books, page 1, when they tap 'My books' on an ephemeral Shelf", async () => {
    const { bot, calls } = await club(6);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:me", ephemeralMessageId: 78 }));

    const [edit] = callsOf(calls, "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({ receiver_user_id: ALICE.id, ephemeral_message_id: 78 });
    expect(String(edit?.payload.text)).toContain("Books added by Alice");
    expect(titlesIn(String(edit?.payload.text))).toEqual([5, 3, 1]);
    expect(publicEdits(calls)).toEqual([]);
  });

  it("pages a Member's list ephemerally too", async () => {
    const { bot, calls } = await club(30);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `sh:m:${ALICE.id}:1`, ephemeralMessageId: 79 }));

    const [edit] = callsOf(calls, "editEphemeralMessageText");
    expect(edit?.payload).toMatchObject({ receiver_user_id: BOB.id, ephemeral_message_id: 79 });
    expect(titlesIn(String(edit?.payload.text))).toEqual([9, 7, 5, 3, 1]);
  });

  it("keeps replying publicly to a /book_shelf sent as a normal message", async () => {
    const { bot, calls } = await club(3);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(reply?.payload.reply_parameters).toBeUndefined();
    expect(reply?.payload.ephemeral_message_parameters).toBeUndefined();
  });

  it("keeps editing a public Shelf message publicly", async () => {
    const { bot, calls } = await club(23);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:1" }));

    expect(callsOf(calls, "editEphemeralMessageText")).toEqual([]);
    expect(callsOf(calls, "editMessageText")).toHaveLength(1);
  });

  it("treats an ephemeral edit that changes nothing as done", async () => {
    const fixture = await club(23);
    fixture.bot.api.config.use(async (prev, method, payload, signal) =>
      method === "editEphemeralMessageText"
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ({ ok: false, error_code: 400, description: "Bad Request: message is not modified" } as any)
        : prev(method, payload, signal),
    );
    await expect(
      fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:1", ephemeralMessageId: 80 })),
    ).resolves.toBeUndefined();
    expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("refuses a group that isn't authorized, publicly, without showing a Shelf", async () => {
    const fixture = botFixture({ authorizedClubs: [] });
    await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_shelf", ephemeral: true }));

    expect(fixture.calls.map((call) => call.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(fixture.calls[0]?.payload.text).toContain("private book club bot");
    expect(fixture.calls[0]?.payload.ephemeral_message_parameters).toBeUndefined();
  });

  it("reads the Club of an ephemeral Shelf from the chat, never another Club's Books", async () => {
    const fixture = await club(23, CLUB_B);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:a:1", ephemeralMessageId: 81 }));

    const [edit] = callsOf(fixture.calls, "editEphemeralMessageText");
    expect(edit?.payload.chat_id).toBe(CLUB_A);
    expect(String(edit?.payload.text)).toContain("/book_add");
  });
});

describe("Shelf Reading views (003 US-002, US-003, US-004)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const lastEdit = (calls: ReturnType<typeof botFixture>["calls"]) => callsOf(calls, "editMessageText").at(-1);
  const textOf = (call: { payload: Record<string, unknown> } | undefined) => String(call?.payload.text);
  const titlesIn = (text: string) => [...text.matchAll(/>Book (\d+)</g)].map((match) => Number(match[1]));
  const visible = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

  const ANA = toMemberId(11);
  const LUIS = toMemberId(12);
  const MARTA = toMemberId(13);
  const PEDRO = toMemberId(14);

  /** A Club with Books "Book 1".."Book <count>" (ids r1..), and Ana, Luis, Marta and Pedro in the member directory. */
  async function club(count: number, clubId = CLUB_A) {
    const fixture = botFixture();
    for (const [id, displayName] of [[ANA, "Ana"], [LUIS, "Luis"], [MARTA, "Marta"], [PEDRO, "Pedro"]] as const) {
      await fixture.members.record({ id, displayName });
    }
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id: `r${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(clubId), `r${n}`, { title: `Book ${n}`, author: null, coverUrl: null, isbn: null }, "extracted");
    }
    const set = (memberId: number, book: number, status: "want_to_read" | "reading" | "finished" | "abandoned", at = book, inClub = clubId) =>
      fixture.readings.setStatus(toClubId(inClub), toMemberId(memberId), `r${book}`, status, new Date(at * 1000));
    return { ...fixture, set };
  }

  describe("Reading now (US-002)", () => {
    it("shows who is reading, then who wants to read, each Book with its Members", async () => {
      const fixture = await club(3);
      await fixture.set(ANA, 1, "reading", 1);
      await fixture.set(LUIS, 1, "reading", 2);
      await fixture.set(MARTA, 2, "want_to_read");
      await fixture.set(PEDRO, 3, "finished");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const edit = lastEdit(fixture.calls);
      expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      const text = textOf(edit);
      expect(text).toContain("Reading now");
      expect(text).toContain("page 1 of 1");
      expect(text).toContain('<b>Reading</b>\n• <a href="https://example.com/1">Book 1</a> — Ana, Luis');
      expect(text).toContain('<b>Want to read</b>\n• <a href="https://example.com/2">Book 2</a> — Marta');
      expect(text.indexOf("<b>Reading</b>")).toBeLessThan(text.indexOf("<b>Want to read</b>"));
      expect(text).not.toContain("Book 3");
      expect(callsOf(fixture.calls, "answerCallbackQuery")).toHaveLength(1);
    });

    it("omits a section without Readings", async () => {
      const fixture = await club(1);
      await fixture.set(MARTA, 1, "want_to_read");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(textOf(lastEdit(fixture.calls))).toContain("<b>Want to read</b>");
      expect(textOf(lastEdit(fixture.calls))).not.toContain("<b>Reading</b>");
    });

    it("shows the author, and a Book without a title by its link label", async () => {
      const fixture = await club(1);
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "x", canonicalUrl: "https://www.example.com/books/x", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
      await fixture.books.saveMetadata(toClubId(CLUB_A), "r1", { title: "Dune", author: "Frank Herbert", coverUrl: null, isbn: null }, "extracted");
      await fixture.set(ANA, 1, "reading", 1);
      await fixture.readings.setStatus(toClubId(CLUB_A), ANA, "x", "reading", new Date(0));
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain('<a href="https://example.com/1">Dune</a> by Frank Herbert — Ana');
      expect(text).toContain('<a href="https://www.example.com/books/x">example.com/books/x</a> — Ana');
    });

    it("says nobody is reading yet, suggests the status commands and keeps the toggle", async () => {
      const fixture = await club(2);
      await fixture.set(PEDRO, 1, "finished");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("Nobody in this club is reading or wants to read a book yet");
      expect(textOf(edit)).toContain("/book_reading");
      expect(textOf(edit)).toContain("/book_want");
      expect(keyboardOf(edit)).toEqual([
        [
          { text: "All books", callback_data: "sh:a:0" },
          { text: "My books", callback_data: "sh:me" },
        ],
        [
          { text: "✓ Reading now", callback_data: "sh:r:0" },
          { text: "History", callback_data: "sh:h:0" },
        ],
        [{ text: "Recommended", callback_data: "sh:s:0" }],
      ]);
    });

    it("suggests /book_add, without buttons, when the Club has no Books", async () => {
      const fixture = await club(0);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(textOf(lastEdit(fixture.calls))).toContain("/book_add");
      expect(keyboardOf(lastEdit(fixture.calls))).toEqual([]);
    });

    it("shows Member names literally", async () => {
      const fixture = await club(1);
      await fixture.members.record({ id: ANA, displayName: "<b>Ana</b> & co" });
      await fixture.set(ANA, 1, "reading");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(textOf(lastEdit(fixture.calls))).toContain("— &lt;b&gt;Ana&lt;/b&gt; &amp; co");
    });

    it("names a Member missing from the member directory generically", async () => {
      const fixture = await club(1);
      await fixture.set(99, 1, "reading");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(textOf(lastEdit(fixture.calls))).toContain("— A member");
    });

    it("lists only the first names that fit, then how many more Members there are", async () => {
      const fixture = await club(1);
      for (let n = 0; n < 40; n++) {
        await fixture.members.record({ id: toMemberId(500 + n), displayName: `Member number ${n}` });
        await fixture.set(500 + n, 1, "reading", n);
      }
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain("— Member number 0, Member number 1, ");
      expect(text).toMatch(/Member number \d+ and \d+ more/);
      const [, shown = "", more = "0"] = /— (.*) and (\d+) more/.exec(text) ?? [];
      expect(shown.split(", ").length + Number(more)).toBe(40);
    });

    it("keeps a full page of long titles, authors and names within Telegram's message limit", async () => {
      const fixture = await club(10);
      for (let n = 1; n <= 10; n++) {
        await fixture.books.saveMetadata(toClubId(CLUB_A), `r${n}`, { title: "T".repeat(256), author: "A".repeat(200), coverUrl: null, isbn: null }, "extracted");
      }
      for (let m = 0; m < 50; m++) {
        await fixture.members.record({ id: toMemberId(600 + m), displayName: "N".repeat(129) });
        for (let n = 1; n <= 10; n++) await fixture.set(600 + m, n, n % 2 === 0 ? "reading" : "want_to_read");
      }
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(visible(textOf(lastEdit(fixture.calls))).length).toBeLessThanOrEqual(4096);
    });

    it("never shows Readings of another Club, whatever the button says", async () => {
      const fixture = await club(2);
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_B), id: "r2", canonicalUrl: "https://example.com/elsewhere", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
      await fixture.set(ANA, 1, "reading");
      await fixture.set(LUIS, 2, "reading", 2, CLUB_B);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain("Book 1</a> — Ana");
      expect(text).not.toContain("Luis");
      expect(text).not.toContain("elsewhere");
    });

    it("forgets the Readings of a removed Book", async () => {
      const fixture = await club(2);
      await fixture.set(ANA, 1, "reading");
      await fixture.set(LUIS, 2, "reading");
      await fixture.books.remove(toClubId(CLUB_A), "r2");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      expect(textOf(lastEdit(fixture.calls))).not.toContain("Luis");
    });

    it("edits an ephemeral Shelf for the tapper only", async () => {
      const fixture = await club(1);
      await fixture.set(ANA, 1, "reading");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0", ephemeralMessageId: 90 }));

      expect(callsOf(fixture.calls, "editMessageText")).toEqual([]);
      const [edit] = callsOf(fixture.calls, "editEphemeralMessageText");
      expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: BOB.id, ephemeral_message_id: 90 });
      expect(textOf(edit)).toContain("Book 1</a> — Ana");
    });
  });

  describe("Shelf toggle with the Reading views", () => {
    it("adds a Reading now | History row under All books | My books on every list", async () => {
      const fixture = await club(23);
      await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_shelf" }));
      expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0])).toEqual([
        [{ text: "Next »", callback_data: "sh:a:1" }],
        [
          { text: "✓ All books", callback_data: "sh:a:0" },
          { text: "My books", callback_data: "sh:me" },
        ],
        [
          { text: "Reading now", callback_data: "sh:r:0" },
          { text: "History", callback_data: "sh:h:0" },
        ],
        [{ text: "Recommended", callback_data: "sh:s:0" }],
      ]);
    });
  });

  describe("paging Reading now (US-003)", () => {
    /** 23 Books: Ana reads Books 1..13 and wants to read Books 14..23, so Reading continues onto page 2. */
    async function busyClub() {
      const fixture = await club(23);
      for (let n = 1; n <= 23; n++) await fixture.set(ANA, n, n <= 13 ? "reading" : "want_to_read");
      return fixture;
    }

    it("shows the first 10 items, the page and a next button above the toggle", async () => {
      const fixture = await busyClub();
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:0" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("page 1 of 3");
      expect(titlesIn(textOf(edit))).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
      expect(keyboardOf(edit)[0]).toEqual([{ text: "Next »", callback_data: "sh:r:1" }]);
      expect(keyboardOf(edit).slice(1).flat().map((button) => button.text)).toEqual(["All books", "My books", "✓ Reading now", "History", "Recommended"]);
    });

    it("repeats a section's heading when it continues on the next page", async () => {
      const fixture = await busyClub();
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:1" }));

      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain("page 2 of 3");
      expect(titlesIn(text)).toEqual([3, 2, 1, 23, 22, 21, 20, 19, 18, 17]);
      expect(text.indexOf("<b>Reading</b>")).toBeGreaterThan(-1);
      expect(text.indexOf("<b>Reading</b>")).toBeLessThan(text.indexOf("Book 3<"));
      expect(text.indexOf("<b>Want to read</b>")).toBeLessThan(text.indexOf("Book 23<"));
      expect(keyboardOf(lastEdit(fixture.calls))[0]).toEqual([
        { text: "« Previous", callback_data: "sh:r:0" },
        { text: "Next »", callback_data: "sh:r:2" },
      ]);
    });

    it("shows the last items with only a previous button on the last page", async () => {
      const fixture = await busyClub();
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:2" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("page 3 of 3");
      expect(titlesIn(textOf(edit))).toEqual([16, 15, 14]);
      expect(keyboardOf(edit)[0]).toEqual([{ text: "« Previous", callback_data: "sh:r:1" }]);
    });

    it("reads the Readings afresh and shows the last existing page when there are fewer now", async () => {
      const fixture = await busyClub();
      for (let n = 1; n <= 20; n++) await fixture.readings.clearStatus(toClubId(CLUB_A), ANA, `r${n}`);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:1" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("page 1 of 1");
      expect(titlesIn(textOf(edit))).toEqual([23, 22, 21]);
      expect(keyboardOf(edit)[0]?.map((button) => button.text)).toEqual(["All books", "My books"]);
    });

    it("ignores a page number that doesn't fit the callback format", async () => {
      const fixture = await busyClub();
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:r:99999" }));
      expect(lastEdit(fixture.calls)).toBeUndefined();
    });
  });

  describe("History (US-004)", () => {
    it("shows who finished, then who abandoned, each Book with its Members", async () => {
      const fixture = await club(3);
      await fixture.set(MARTA, 2, "finished");
      await fixture.set(LUIS, 3, "abandoned");
      await fixture.set(ANA, 1, "reading");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:0" }));

      const edit = lastEdit(fixture.calls);
      const text = textOf(edit);
      expect(text).toContain("History");
      expect(text).toContain('<b>Finished</b>\n• <a href="https://example.com/2">Book 2</a> — Marta');
      expect(text).toContain('<b>Abandoned</b>\n• <a href="https://example.com/3">Book 3</a> — Luis');
      expect(text.indexOf("<b>Finished</b>")).toBeLessThan(text.indexOf("<b>Abandoned</b>"));
      expect(text).not.toContain("Book 1<");
      expect(keyboardOf(edit).slice(-2)).toEqual([
        [
          { text: "Reading now", callback_data: "sh:r:0" },
          { text: "✓ History", callback_data: "sh:h:0" },
        ],
        [{ text: "Recommended", callback_data: "sh:s:0" }],
      ]);
    });

    it("omits a section without Readings", async () => {
      const fixture = await club(1);
      await fixture.set(MARTA, 1, "finished");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:0" }));

      expect(textOf(lastEdit(fixture.calls))).not.toContain("<b>Abandoned</b>");
    });

    it("says nobody has finished or abandoned a Book yet and suggests /book_done and /book_abandon", async () => {
      const fixture = await club(1);
      await fixture.set(ANA, 1, "reading");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:0" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("Nobody in this club has finished or abandoned a book yet");
      expect(textOf(edit)).toContain("/book_done");
      expect(textOf(edit)).toContain("/book_abandon");
      expect(keyboardOf(edit).at(-2)?.map((button) => button.text)).toEqual(["Reading now", "✓ History"]);
    });

    it("pages its items like Reading now", async () => {
      const fixture = await club(15);
      for (let n = 1; n <= 15; n++) await fixture.set(PEDRO, n, "finished");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:0" }));
      expect(keyboardOf(lastEdit(fixture.calls))[0]).toEqual([{ text: "Next »", callback_data: "sh:h:1" }]);

      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:1" }));
      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain("page 2 of 2");
      expect(titlesIn(text)).toEqual([5, 4, 3, 2, 1]);
    });

    it("never shows Readings of another Club", async () => {
      const fixture = await club(1);
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_B), id: "r1", canonicalUrl: "https://example.com/elsewhere", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
      await fixture.set(MARTA, 1, "finished", 1, CLUB_B);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:h:0" }));

      expect(textOf(lastEdit(fixture.calls))).not.toContain("Marta");
      expect(textOf(lastEdit(fixture.calls))).toContain("Nobody in this club has finished");
    });
  });
});

describe("Ratings on the Shelf (010)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const lastEdit = (calls: ReturnType<typeof botFixture>["calls"]) => callsOf(calls, "editMessageText").at(-1);
  const textOf = (call: { payload: Record<string, unknown> } | undefined) => String(call?.payload.text);
  const visible = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

  const ANA = toMemberId(11);
  const LUIS = toMemberId(12);

  /** A Club with "Dune" (by Frank Herbert), "Emma" and "Ulysses" (newest), and Ana and Luis in the member directory. */
  async function club(clubId = CLUB_A) {
    const fixture = botFixture();
    await fixture.members.record({ id: ANA, displayName: "Ana" });
    await fixture.members.record({ id: LUIS, displayName: "Luis" });
    for (const [n, id, title, author] of [[1, "dune", "Dune", "Frank Herbert"], [2, "emma", "Emma", null], [3, "ulysses", "Ulysses", null]] as const) {
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: `https://example.com/${id}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(n * 1000) });
      await fixture.books.saveMetadata(toClubId(clubId), id, { title, author, coverUrl: null, isbn: null }, "extracted");
    }
    const recommend = (memberId: number, bookId: string, rating: 1 | 2 | 3 | 4 | 5, at = 1, inClub = clubId) =>
      fixture.recommendations.recommend(toClubId(inClub), toMemberId(memberId), bookId, rating, new Date(at * 1000));
    return { ...fixture, recommend };
  }

  describe("Shelf entries (FR-001)", () => {
    it("shows each recommended Book's average Rating and count, and nothing on the others", async () => {
      const fixture = await club();
      await fixture.recommend(ANA, "dune", 4);
      await fixture.recommend(LUIS, "dune", 5);
      await fixture.bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: BOB, text: "/book_shelf" }));

      const text = lastText(fixture.calls);
      expect(text).toContain('<a href="https://example.com/dune">Dune</a> — Frank Herbert · ★ 4.5 (2)');
      expect(text).toContain('<a href="https://example.com/emma">Emma</a>\n');
      expect(text).not.toContain("Emma</a> ·");
    });

    it("shows the Ratings on a Member's list too, and only this Club's Recommendations count", async () => {
      const fixture = await club();
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_B), id: "dune", canonicalUrl: "https://example.com/dune", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
      await fixture.recommend(ANA, "dune", 3);
      await fixture.recommend(LUIS, "dune", 1, 1, CLUB_B);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "sh:me" }));

      expect(textOf(lastEdit(fixture.calls))).toContain("Frank Herbert · ★ 3.0 (1)");
    });
  });

  describe("Recommended view (FR-002–FR-004)", () => {
    it("lists recommended Books best rated first, with each recommender's stars", async () => {
      const fixture = await club();
      await fixture.recommend(ANA, "dune", 4, 1);
      await fixture.recommend(LUIS, "dune", 5, 2);
      await fixture.recommend(LUIS, "emma", 5, 1);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));

      const edit = lastEdit(fixture.calls);
      expect(edit?.payload).toMatchObject({ parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      expect(textOf(edit)).toBe(
        [
          "⭐ <b>Recommended</b> · page 1 of 1",
          '• <a href="https://example.com/emma">Emma</a> — ★ 5.0 (1)\nLuis ★★★★★',
          '• <a href="https://example.com/dune">Dune</a> by Frank Herbert — ★ 4.5 (2)\nAna ★★★★☆, Luis ★★★★★',
        ].join("\n\n"),
      );
      expect(keyboardOf(edit)).toEqual([
        [
          { text: "All books", callback_data: "sh:a:0" },
          { text: "My books", callback_data: "sh:me" },
        ],
        [
          { text: "Reading now", callback_data: "sh:r:0" },
          { text: "History", callback_data: "sh:h:0" },
        ],
        [{ text: "✓ Recommended", callback_data: "sh:s:0" }],
      ]);
    });

    it("reads Recommendations afresh on every tap: a withdrawn one is gone (BR-002)", async () => {
      const fixture = await club();
      await fixture.recommend(ANA, "dune", 4, 1);
      await fixture.recommend(LUIS, "dune", 2, 2);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));
      expect(textOf(lastEdit(fixture.calls))).toContain("★ 3.0 (2)");

      await fixture.recommendations.withdraw(toClubId(CLUB_A), LUIS, "dune");
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));
      expect(textOf(lastEdit(fixture.calls))).toContain("★ 4.0 (1)\nAna ★★★★☆");
      expect(textOf(lastEdit(fixture.calls))).not.toContain("Luis");
    });

    it("pages ten Books at a time, above the toggle", async () => {
      const fixture = botFixture();
      for (let n = 1; n <= 12; n++) {
        await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: `s${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
        await fixture.recommendations.recommend(toClubId(CLUB_A), ANA, `s${n}`, 5, new Date(n * 1000));
      }
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));
      expect(textOf(lastEdit(fixture.calls))).toContain("page 1 of 2");
      expect(keyboardOf(lastEdit(fixture.calls))[0]).toEqual([{ text: "Next »", callback_data: "sh:s:1" }]);

      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:9" }));
      expect(textOf(lastEdit(fixture.calls))).toContain("page 2 of 2");
      expect(keyboardOf(lastEdit(fixture.calls))[0]).toEqual([{ text: "« Previous", callback_data: "sh:s:0" }]);
    });

    it("hints /book_recommend and keeps the toggle when nothing is recommended in this Club (FR-004)", async () => {
      const fixture = await club();
      await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_B), id: "dune", canonicalUrl: "https://example.com/dune", addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
      await fixture.recommend(ANA, "dune", 5, 1, CLUB_B);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));

      const edit = lastEdit(fixture.calls);
      expect(textOf(edit)).toContain("Nobody in this club has recommended a book yet");
      expect(textOf(edit)).toContain("/book_recommend");
      expect(keyboardOf(edit).at(-1)).toEqual([{ text: "✓ Recommended", callback_data: "sh:s:0" }]);
    });

    it("hints /book_add without buttons for a Club without Books", async () => {
      const fixture = botFixture();
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));
      expect(textOf(lastEdit(fixture.calls))).toContain("/book_add");
      expect(keyboardOf(lastEdit(fixture.calls))).toEqual([]);
    });

    it("displays names and titles literally and names unknown Members, within Telegram's limit", async () => {
      const fixture = botFixture();
      for (let n = 1; n <= 10; n++) {
        const id = `l${n}`;
        await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(ALICE.id), addedAt: new Date(0) });
        await fixture.books.saveMetadata(toClubId(CLUB_A), id, { title: "<T>".repeat(90), author: "A".repeat(200), coverUrl: null, isbn: null }, "extracted");
        for (let m = 1; m <= 30; m++) {
          if (m > 1) await fixture.members.record({ id: toMemberId(1000 + m), displayName: `<${"N".repeat(60)}>` });
          await fixture.recommendations.recommend(toClubId(CLUB_A), toMemberId(1000 + m), id, 3, new Date(m * 1000));
        }
      }
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0" }));

      const text = textOf(lastEdit(fixture.calls));
      expect(text).toContain("&lt;T&gt;");
      expect(text).toContain("A member ★★★☆☆, &lt;NNN");
      expect(text).toMatch(/ and \d+ more/);
      expect(visible(text).length).toBeLessThanOrEqual(4096);
    });

    it("edits a private Shelf privately", async () => {
      const fixture = await club();
      await fixture.recommend(ANA, "dune", 4);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "sh:s:0", ephemeralMessageId: 90 }));

      const [edit] = callsOf(fixture.calls, "editEphemeralMessageText");
      expect(edit?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: BOB.id, ephemeral_message_id: 90 });
      expect(String(edit?.payload.text)).toContain("★ 4.0 (1)");
    });
  });
});

describe("/book_recommend (008 US-001)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);
  const edits = (calls: ReturnType<typeof botFixture>["calls"]) => calls.filter((call) => call.method.startsWith("edit"));

  /** Books 1..count in the Club, book 1 added first; book 1 is "Dune <1>" by Frank Herbert. */
  async function club(count: number, clubId = CLUB_A) {
    const fixture = botFixture();
    for (let n = 1; n <= count; n++) {
      await fixture.books.addIfAbsent({ clubId: toClubId(clubId), id: `s${n}`, canonicalUrl: `https://example.com/${n}`, addedBy: toMemberId(BOB.id), addedAt: new Date(n * 1000) });
      const metadata = n === 1 ? { title: "Dune <1>", author: "Frank Herbert" } : { title: `Book ${n}`, author: null };
      await fixture.books.saveMetadata(toClubId(clubId), `s${n}`, { ...metadata, coverUrl: null, isbn: null }, "extracted");
    }
    return fixture;
  }

  const recommendationsOf = (fixture: ReturnType<typeof botFixture>) =>
    fixture.recommendations.recommendations.map((r) => `${r.clubId}:${r.memberId}:${r.bookId}:${r.rating}`);

  it("answers an ephemeral /book_recommend with a private keyboard of the Club's Books, newest first", async () => {
    const { bot, calls } = await club(2);
    const update = messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_recommend", ephemeral: true });
    await bot.handleUpdate(update);

    expect(calls.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(calls[0]?.payload).toMatchObject({
      chat_id: CLUB_A,
      text: "Which book do you recommend to the club?",
      reply_parameters: { ephemeral_message_id: update.message?.ephemeral_message_id },
      ephemeral_message_parameters: { receiver_user_id: ALICE.id },
    });
    expect(keyboardOf(calls[0]).flat()).toEqual([
      { text: "Book 2", callback_data: "rc:s2" },
      { text: "Dune <1> — Frank Herbert", callback_data: "rc:s1" },
    ]);
  });

  it("pages the keyboard, 10 Books per page, editing it for the tapper only", async () => {
    const { bot, calls } = await club(12);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_recommend", ephemeral: true }));
    expect(keyboardOf(calls[0]).flat().at(-1)).toEqual({ text: "Next »", callback_data: "rcp:1" });
    calls.length = 0;

    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcp:1", ephemeralMessageId: 70 }));

    expect(edits(calls).map((call) => call.method)).toEqual(["editEphemeralMessageReplyMarkup"]);
    expect(edits(calls)[0]?.payload).toMatchObject({ chat_id: CLUB_A, receiver_user_id: ALICE.id, ephemeral_message_id: 70 });
    expect(keyboardOf(edits(calls)[0]).flat().map((button) => button.callback_data)).toEqual(["rc:s2", "rc:s1", "rcp:0"]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("tells only the requester to use /book_add when the Club has no Books (FR-006)", async () => {
    const { bot, calls } = await club(0);
    await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_recommend", ephemeral: true }));

    const [reply] = callsOf(calls, "sendMessage");
    expect(String(reply?.payload.text)).toContain("/book_add");
    expect(reply?.payload.ephemeral_message_parameters).toEqual({ receiver_user_id: ALICE.id });
  });

  it("turns the keyboard into a private star picker for the picked Book (FR-002)", async () => {
    const { bot, calls } = await club(1);
    await bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rc:s1", ephemeralMessageId: 71 }));

    expect(edits(calls).map((call) => call.method)).toEqual(["editEphemeralMessageText"]);
    expect(edits(calls)[0]?.payload).toMatchObject({
      chat_id: CLUB_A,
      receiver_user_id: ALICE.id,
      ephemeral_message_id: 71,
      parse_mode: "HTML",
      text: "How many stars do you give <b>Dune &lt;1&gt; — Frank Herbert</b>?",
    });
    expect(keyboardOf(edits(calls)[0])).toEqual([
      [{ text: "★★★★★", callback_data: "rcs:s1:5" }],
      [{ text: "★★★★☆", callback_data: "rcs:s1:4" }],
      [{ text: "★★★☆☆", callback_data: "rcs:s1:3" }],
      [{ text: "★★☆☆☆", callback_data: "rcs:s1:2" }],
      [{ text: "★☆☆☆☆", callback_data: "rcs:s1:1" }],
    ]);
    expect(callsOf(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  it("says the Book no longer exists when a removed Book is picked, and saves nothing (FR-006)", async () => {
    const fixture = await club(1);
    await fixture.books.remove(toClubId(CLUB_A), "s1");
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rc:s1", ephemeralMessageId: 72 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:4", ephemeralMessageId: 72 }));

    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery", "answerCallbackQuery"]);
    expect(fixture.calls.map((call) => call.payload.text)).toEqual(["This book no longer exists.", "This book no longer exists."]);
    expect(recommendationsOf(fixture)).toEqual([]);
  });

  it("saves a first Recommendation, confirms it privately and announces it in the group (FR-003)", async () => {
    const fixture = await club(1);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:4", ephemeralMessageId: 73 }));

    expect(recommendationsOf(fixture)).toEqual([`${CLUB_A}:${ALICE.id}:s1:4`]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["editEphemeralMessageText", "sendMessage", "answerCallbackQuery"]);
    const [confirmation, announcement] = fixture.calls;
    expect(confirmation?.payload).toMatchObject({
      receiver_user_id: ALICE.id,
      ephemeral_message_id: 73,
      text: "⭐ You recommended <b>Dune &lt;1&gt; — Frank Herbert</b> ★★★★☆ to the club.",
    });
    expect(confirmation?.payload.reply_markup).toBeUndefined();
    expect(announcement?.payload).toMatchObject({
      chat_id: CLUB_A,
      parse_mode: "HTML",
      text: '⭐ Alice recommends <a href="https://example.com/1">Dune &lt;1&gt;</a> by Frank Herbert ★★★★☆',
    });
    expect(announcement?.payload.reply_parameters).toBeUndefined();
    expect(announcement?.payload.ephemeral_message_parameters).toBeUndefined();
  });

  it("names a Book without a title by its link label in the announcement", async () => {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "u1", canonicalUrl: "https://example.com/books/42", addedBy: toMemberId(BOB.id), addedAt: new Date(0) });
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:u1:5", ephemeralMessageId: 74 }));

    expect(callsOf(fixture.calls, "sendMessage")[0]?.payload.text).toBe('⭐ Alice recommends <a href="https://example.com/books/42">example.com/books/42</a> ★★★★★');
  });

  it("replaces the Rating of a repeat Recommendation and confirms only to the Member: nothing is posted (FR-004)", async () => {
    const fixture = await club(1);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:4", ephemeralMessageId: 75 }));
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:2", ephemeralMessageId: 76 }));

    expect(recommendationsOf(fixture)).toEqual([`${CLUB_A}:${ALICE.id}:s1:2`]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["editEphemeralMessageText", "answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload).toMatchObject({
      receiver_user_id: ALICE.id,
      ephemeral_message_id: 76,
      text: "⭐ You changed your rating of <b>Dune &lt;1&gt; — Frank Herbert</b> to ★★☆☆☆.",
    });
  });

  it("announces once when the same star tap is delivered twice (EDGE-001)", async () => {
    const fixture = await club(1);
    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:4", ephemeralMessageId: 77 });
    await fixture.bot.handleUpdate(tap);
    await fixture.bot.handleUpdate(tap);

    expect(recommendationsOf(fixture)).toEqual([`${CLUB_A}:${ALICE.id}:s1:4`]);
    expect(callsOf(fixture.calls, "sendMessage")).toHaveLength(1);
  });

  it("saves nothing for a Rating outside 1–5 or a Book of another Club (BR-002, ADR 0004)", async () => {
    const fixture = await club(1, CLUB_B);
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:s1:4", ephemeralMessageId: 78 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: ALICE, data: "rcs:s1:6", ephemeralMessageId: 78 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: ALICE, data: "rcs:s1:0", ephemeralMessageId: 78 }));

    expect(recommendationsOf(fixture)).toEqual([]);
    expect(callsOf(fixture.calls, "sendMessage")).toEqual([]);
  });

  describe("public fallback", () => {
    it("shows a shared public keyboard for /book_recommend sent as a normal message", async () => {
      const { bot, calls } = await club(1);
      await bot.handleUpdate(messageUpdate({ chatId: CLUB_A, from: ALICE, text: "/book_recommend" }));

      const [reply] = callsOf(calls, "sendMessage");
      expect(reply?.payload.ephemeral_message_parameters).toBeUndefined();
      expect(keyboardOf(reply).flat().map((button) => button.callback_data)).toEqual(["rc:s1"]);
    });

    it("leaves a public star picker for the others: a first Recommendation is only announced", async () => {
      const fixture = await club(1);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rcs:s1:3", messageId: 4100 }));

      expect(recommendationsOf(fixture)).toEqual([`${CLUB_A}:${BOB.id}:s1:3`]);
      expect(fixture.calls.map((call) => call.method)).toEqual(["sendMessage", "answerCallbackQuery"]);
      expect(String(fixture.calls[0]?.payload.text)).toContain("Bob recommends");
    });

    it("confirms a changed Rating only to the tapper, as an ephemeral reply to the tap (FR-004)", async () => {
      const fixture = await club(1);
      await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rcs:s1:3", messageId: 4100 }));
      fixture.calls.length = 0;

      const tap = callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rcs:s1:5", messageId: 4100 });
      await fixture.bot.handleUpdate(tap);

      expect(fixture.calls.map((call) => call.method)).toEqual(["sendMessage", "answerCallbackQuery"]);
      expect(fixture.calls[0]?.payload).toMatchObject({
        text: "⭐ You changed your rating of <b>Dune &lt;1&gt; — Frank Herbert</b> to ★★★★★.",
        ephemeral_message_parameters: { callback_query_id: tap.callback_query?.id },
      });
    });
  });
});

describe("Withdraw a Recommendation (008 US-002)", () => {
  type Keyboard = { text: string; callback_data: string }[][];
  const keyboardOf = (call: { payload: Record<string, unknown> } | undefined): Keyboard =>
    ((call?.payload.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ?? []);

  async function clubWithBook() {
    const fixture = botFixture();
    await fixture.books.addIfAbsent({ clubId: toClubId(CLUB_A), id: "b1", canonicalUrl: "https://example.com/1", addedBy: toMemberId(BOB.id), addedAt: new Date(0) });
    await fixture.books.saveMetadata(toClubId(CLUB_A), "b1", { title: "Dune <1>", author: null, coverUrl: null, isbn: null }, "extracted");
    return fixture;
  }

  const recommendationsOf = (fixture: ReturnType<typeof botFixture>) =>
    fixture.recommendations.recommendations.map((r) => `${r.memberId}:${r.bookId}:${r.rating}`);

  it("puts a Withdraw button naming the recommender on every announcement", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 80 }));
    expect(keyboardOf(callsOf(fixture.calls, "sendMessage")[0])).toEqual([[{ text: "Withdraw", callback_data: `rcw:${ALICE.id}:b1` }]]);
  });

  it("deletes the recommender's Recommendation and tells only them, as an ephemeral reply to the tap", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 81 }));
    fixture.calls.length = 0;

    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rcw:${ALICE.id}:b1`, messageId: 4200 });
    await fixture.bot.handleUpdate(tap);

    expect(recommendationsOf(fixture)).toEqual([]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["sendMessage", "answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload).toMatchObject({
      parse_mode: "HTML",
      text: "↩️ You withdrew your recommendation of <b>Dune &lt;1&gt;</b>.",
      ephemeral_message_parameters: { callback_query_id: tap.callback_query?.id },
    });
    expect(fixture.calls[0]?.payload.reply_markup).toBeUndefined();
  });

  it("changes nothing when another Member taps it, telling only them (BR-003)", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 82 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: "rcs:b1:2", ephemeralMessageId: 83 }));
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rcw:${ALICE.id}:b1`, messageId: 4200 }));

    expect(recommendationsOf(fixture)).toEqual([`${ALICE.id}:b1:4`, `${BOB.id}:b1:2`]);
    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload).toMatchObject({ text: "Only the member who made this recommendation can withdraw it.", show_alert: true });
  });

  it("only tells the recommender there is nothing to withdraw when it was already withdrawn", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 84 }));
    const tap = callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rcw:${ALICE.id}:b1`, messageId: 4200 });
    await fixture.bot.handleUpdate(tap);
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(tap);

    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toBe("You have no recommendation of Dune <1> to withdraw.");
  });

  it("announces a new Recommendation of the Book after a withdrawal (RISK-002)", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 85 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: `rcw:${ALICE.id}:b1`, messageId: 4200 }));
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:3", ephemeralMessageId: 86 }));

    expect(callsOf(fixture.calls, "sendMessage").map((call) => String(call.payload.text))).toEqual([expect.stringContaining("Alice recommends")]);
  });

  it("says privately that the Book no longer exists when it was removed (EDGE-002)", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 87 }));
    await fixture.books.remove(toClubId(CLUB_A), "b1");
    fixture.calls.length = 0;

    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: BOB, data: `rcw:${ALICE.id}:b1`, messageId: 4200 }));

    expect(fixture.calls.map((call) => call.method)).toEqual(["answerCallbackQuery"]);
    expect(fixture.calls[0]?.payload.text).toBe("This book no longer exists.");
  });

  it("never withdraws a Recommendation in another Club, whatever the button says", async () => {
    const fixture = await clubWithBook();
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_A, from: ALICE, data: "rcs:b1:4", ephemeralMessageId: 88 }));
    await fixture.bot.handleUpdate(callbackQueryUpdate({ chatId: CLUB_B, from: ALICE, data: `rcw:${ALICE.id}:b1`, messageId: 4200 }));
    expect(recommendationsOf(fixture)).toEqual([`${ALICE.id}:b1:4`]);
  });
});
