import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { CompleteBookMetadata } from "./complete-book-metadata.ts";
import { RequestBookDetails } from "./request-book-details.ts";

const club = toClubId(-1);
const alice = toMemberId(1);
const bob = toMemberId(2);

describe("manual Book details (US-005)", () => {
  let books: InMemoryBookRepository;
  let complete: CompleteBookMetadata;

  beforeEach(async () => {
    books = new InMemoryBookRepository();
    complete = new CompleteBookMetadata(books);
    await books.addIfAbsent({ clubId: club, id: "b1", canonicalUrl: "https://amazon.example.com/dp/1", addedBy: alice, addedAt: new Date(0) });
    await books.saveMetadata(club, "b1", { title: null, author: null, coverUrl: "https://covers.example.com/1.jpg", isbn: null }, "failed");
    await new RequestBookDetails(books).execute({ clubId: club, bookId: "b1", requestId: 555 });
  });

  it("completes the Book from the adder's reply and marks it manual, keeping the cover", async () => {
    const result = await complete.execute({ clubId: club, memberId: alice, requestId: 555, text: "Dune — Frank Herbert" });

    expect(result).toEqual({ kind: "completed", book: expect.objectContaining({ title: "Dune", author: "Frank Herbert" }) });
    expect(books.books[0]).toMatchObject({
      title: "Dune",
      author: "Frank Herbert",
      coverUrl: "https://covers.example.com/1.jpg",
      metadataStatus: "manual",
    });
  });

  it("accepts a title without an author", async () => {
    await complete.execute({ clubId: club, memberId: alice, requestId: 555, text: "Dune" });
    expect(books.books[0]).toMatchObject({ title: "Dune", author: null });
  });

  it("ignores replies from other Members", async () => {
    expect(await complete.execute({ clubId: club, memberId: bob, requestId: 555, text: "Wrong — Title" })).toEqual({ kind: "not_adder" });
    expect(books.books[0]).toMatchObject({ title: null, metadataStatus: "failed" });
  });

  it("ignores replies to messages that are not a details request of this Club", async () => {
    expect(await complete.execute({ clubId: club, memberId: alice, requestId: 999, text: "Dune" })).toEqual({ kind: "not_a_request" });
    expect(await complete.execute({ clubId: toClubId(-2), memberId: alice, requestId: 555, text: "Dune" })).toEqual({ kind: "not_a_request" });
  });

  it("rejects a reply without a title", async () => {
    expect(await complete.execute({ clubId: club, memberId: alice, requestId: 555, text: " — Frank Herbert" })).toEqual({ kind: "invalid" });
  });

  it("gives the same result when the reply is processed twice", async () => {
    await complete.execute({ clubId: club, memberId: alice, requestId: 555, text: "Dune — Frank Herbert" });
    await complete.execute({ clubId: club, memberId: alice, requestId: 555, text: "Dune — Frank Herbert" });
    expect(books.books).toHaveLength(1);
    expect(books.books[0]).toMatchObject({ title: "Dune", author: "Frank Herbert" });
  });
});
