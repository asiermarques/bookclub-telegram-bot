import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { ListBooksAddedBy } from "./list-books-added-by.ts";
import { RemoveBook } from "./remove-book.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const alice = toMemberId(1);
const bob = toMemberId(2);

describe("Book removal (US-006)", () => {
  let books: InMemoryBookRepository;

  async function add(clubId: typeof club, id: string, addedBy: typeof alice) {
    await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${id}`, addedBy, addedAt: new Date(0) });
  }

  beforeEach(async () => {
    books = new InMemoryBookRepository();
    await add(club, "x", alice);
    await add(club, "y", bob);
    await add(otherClub, "z", alice);
  });

  it("lists only the Books the Member added in this Club", async () => {
    const listed = await new ListBooksAddedBy(books).execute({ clubId: club, memberId: alice });
    expect(listed.map((book) => book.id)).toEqual(["x"]);
  });

  it("lets the adder remove their Book", async () => {
    const result = await new RemoveBook(books).execute({ clubId: club, bookId: "x", memberId: alice });
    expect(result).toEqual({ kind: "removed", book: expect.objectContaining({ id: "x" }) });
    expect(await books.findById(club, "x")).toBeNull();
  });

  it("refuses to remove a Book someone else added", async () => {
    expect(await new RemoveBook(books).execute({ clubId: club, bookId: "x", memberId: bob })).toEqual({ kind: "not_adder" });
    expect(await books.findById(club, "x")).not.toBeNull();
  });

  it("reports a Book that does not exist in this Club", async () => {
    const removeBook = new RemoveBook(books);
    expect(await removeBook.execute({ clubId: club, bookId: "z", memberId: alice })).toEqual({ kind: "not_found" });
    await removeBook.execute({ clubId: club, bookId: "x", memberId: alice });
    expect(await removeBook.execute({ clubId: club, bookId: "x", memberId: alice })).toEqual({ kind: "not_found" });
  });
});
