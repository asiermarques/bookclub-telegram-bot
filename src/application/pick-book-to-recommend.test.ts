import { describe, expect, it } from "vitest";
import { InMemoryBookRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { PickBookToRecommend } from "./pick-book-to-recommend.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);

describe("PickBookToRecommend (008 US-001)", () => {
  it("asks for the Rating of a Book of the Club, and says a Book that isn't in it no longer exists (FR-006)", async () => {
    const books = new InMemoryBookRepository();
    await books.addIfAbsent({ clubId: club, id: "dune", canonicalUrl: "https://example.com/dune", addedBy: toMemberId(9), addedAt: new Date(0) });
    await books.addIfAbsent({ clubId: otherClub, id: "z", canonicalUrl: "https://example.com/z", addedBy: toMemberId(9), addedAt: new Date(0) });
    const pick = new PickBookToRecommend(books);

    expect(await pick.execute({ clubId: club, bookId: "dune" })).toEqual({ kind: "rate", book: expect.objectContaining({ id: "dune" }) });
    expect(await pick.execute({ clubId: club, bookId: "z" })).toEqual({ kind: "book_not_found" });

    await books.remove(club, "dune");
    expect(await pick.execute({ clubId: club, bookId: "dune" })).toEqual({ kind: "book_not_found" });
  });
});
