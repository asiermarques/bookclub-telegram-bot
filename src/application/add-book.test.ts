import { beforeEach, describe, expect, it } from "vitest";
import { fixedClock, InMemoryBookRepository, InMemoryMemberDirectory, sequentialIds } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { AddBook } from "./add-book.ts";

const clubA = toClubId(-1);
const clubB = toClubId(-2);
const alice = { id: toMemberId(1), displayName: "Alice" };
const bob = { id: toMemberId(2), displayName: "Bob" };

describe("AddBook", () => {
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let addBook: AddBook;

  beforeEach(() => {
    books = new InMemoryBookRepository();
    members = new InMemoryMemberDirectory();
    addBook = new AddBook(books, members, fixedClock(), sequentialIds());
  });

  it("stores a pending Book for the Club, attributed to the Member, under its canonical URL", async () => {
    const result = await addBook.execute({ clubId: clubA, member: alice, link: "https://example.com/books/123?utm_source=x" });

    expect(result.kind).toBe("added");
    expect(books.books).toEqual([
      expect.objectContaining({
        clubId: clubA,
        canonicalUrl: "https://example.com/books/123",
        addedBy: alice.id,
        metadataStatus: "pending",
        addedAt: new Date("2026-12-02T10:00:00Z"),
      }),
    ]);
  });

  it("records the Member's display name", async () => {
    await addBook.execute({ clubId: clubA, member: alice, link: "https://example.com/books/123" });
    expect(members.members.get(alice.id)).toEqual(alice);
  });

  it("points to the existing Book when the link is already in the Club", async () => {
    const first = await addBook.execute({ clubId: clubA, member: alice, link: "https://example.com/books/123" });
    const second = await addBook.execute({ clubId: clubA, member: bob, link: "https://example.com/books/123#top" });

    expect(second).toEqual({ kind: "already_in_club", book: first.kind === "added" ? first.book : null });
    expect(books.books).toHaveLength(1);
  });

  it("gives another Club its own Book for the same link", async () => {
    await addBook.execute({ clubId: clubA, member: alice, link: "https://example.com/books/123" });
    const result = await addBook.execute({ clubId: clubB, member: alice, link: "https://example.com/books/123" });

    expect(result.kind).toBe("added");
    expect(books.books).toHaveLength(2);
  });

  it.each(["", "not a url", "http://example.com/books/123"])("stores nothing for the invalid link %j", async (link) => {
    expect(await addBook.execute({ clubId: clubA, member: alice, link })).toEqual({ kind: "invalid_link" });
    expect(books.books).toEqual([]);
  });
});
