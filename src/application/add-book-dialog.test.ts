import { beforeEach, describe, expect, it } from "vitest";
import { fixedClock, InMemoryAddBookDialogs, InMemoryBookRepository, InMemoryMemberDirectory, sequentialIds } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { AddBook } from "./add-book.ts";
import { AnswerAddBookDialog } from "./answer-add-book-dialog.ts";
import { CancelAddBookDialog } from "./cancel-add-book-dialog.ts";
import { OpenAddBookDialog } from "./open-add-book-dialog.ts";

const clubA = toClubId(-1);
const clubB = toClubId(-2);
const alice = { id: toMemberId(1), displayName: "Alice" };
const bob = { id: toMemberId(2), displayName: "Bob" };
const DUNE = "https://example.com/dune";

describe("the add-book dialog (007 US-003)", () => {
  let books: InMemoryBookRepository;
  let dialogs: InMemoryAddBookDialogs;
  let open: OpenAddBookDialog;
  let answer: AnswerAddBookDialog;

  beforeEach(() => {
    books = new InMemoryBookRepository();
    dialogs = new InMemoryAddBookDialogs();
    open = new OpenAddBookDialog(dialogs, fixedClock());
    answer = new AnswerAddBookDialog(dialogs, new AddBook(books, new InMemoryMemberDirectory(), fixedClock(), sequentialIds()));
  });

  it("adds the Book from the Member's answer and closes their dialog", async () => {
    await open.execute({ clubId: clubA, memberId: alice.id });

    const result = await answer.execute({ clubId: clubA, member: alice, text: ` ${DUNE} ` });

    expect(result).toMatchObject({ kind: "added", book: { clubId: clubA, canonicalUrl: DUNE, addedBy: alice.id } });
    expect(await answer.execute({ clubId: clubA, member: alice, text: "https://example.com/other" })).toEqual({ kind: "no_dialog" });
    expect(books.books).toHaveLength(1);
  });

  it("keeps the dialog open after an invalid link or a Book already in the Club", async () => {
    await open.execute({ clubId: clubA, memberId: alice.id });

    expect(await answer.execute({ clubId: clubA, member: alice, text: "the name of the wind" })).toEqual({ kind: "invalid_link" });
    await answer.execute({ clubId: clubA, member: alice, text: DUNE });
    await open.execute({ clubId: clubA, memberId: alice.id });
    expect(await answer.execute({ clubId: clubA, member: alice, text: DUNE })).toMatchObject({ kind: "already_in_club" });
    expect(await answer.execute({ clubId: clubA, member: alice, text: "https://example.com/other" })).toMatchObject({ kind: "added" });
  });

  it("takes no answer from a Member without an open dialog in that Club", async () => {
    await open.execute({ clubId: clubB, memberId: alice.id });
    await open.execute({ clubId: clubA, memberId: bob.id });

    expect(await answer.execute({ clubId: clubA, member: alice, text: DUNE })).toEqual({ kind: "no_dialog" });
    expect(books.books).toEqual([]);
  });

  it("keeps one dialog per Member and Club when opened again", async () => {
    await open.execute({ clubId: clubA, memberId: alice.id });
    await open.execute({ clubId: clubA, memberId: alice.id });

    expect(dialogs.byKey.size).toBe(1);
  });

  it("cancels only the Member's dialog in that Club, idempotently (US-004)", async () => {
    const cancel = new CancelAddBookDialog(dialogs);
    await open.execute({ clubId: clubA, memberId: alice.id });
    await open.execute({ clubId: clubA, memberId: bob.id });
    await open.execute({ clubId: clubB, memberId: alice.id });

    await cancel.execute({ clubId: clubA, memberId: alice.id });
    await cancel.execute({ clubId: clubA, memberId: alice.id });

    expect(await answer.execute({ clubId: clubA, member: alice, text: DUNE })).toEqual({ kind: "no_dialog" });
    expect(await answer.execute({ clubId: clubA, member: bob, text: DUNE })).toMatchObject({ kind: "added" });
    expect(await answer.execute({ clubId: clubB, member: alice, text: DUNE })).toMatchObject({ kind: "added" });
  });
});
