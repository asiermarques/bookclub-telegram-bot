import { beforeEach, describe, expect, it } from "vitest";
import { fixedClock, InMemoryBookRepository, InMemoryMemberDirectory, InMemoryRecommendationRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { RecommendBook } from "./recommend-book.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const alice = { id: toMemberId(1), displayName: "Alice" };

describe("RecommendBook (008 US-001)", () => {
  let recommendations: InMemoryRecommendationRepository;
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let recommendBook: RecommendBook;

  beforeEach(async () => {
    recommendations = new InMemoryRecommendationRepository();
    books = new InMemoryBookRepository(undefined, recommendations);
    members = new InMemoryMemberDirectory();
    recommendBook = new RecommendBook(books, recommendations, members, fixedClock("2026-12-08T10:00:00Z"));
    for (const [clubId, id] of [[club, "dune"], [otherClub, "z"]] as const) {
      await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${id}`, addedBy: toMemberId(9), addedAt: new Date(0) });
    }
  });

  it("saves the Member's first Recommendation of a Book with its Rating and records the Member", async () => {
    const result = await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 });

    expect(result).toEqual({ kind: "recommended", book: expect.objectContaining({ id: "dune" }), rating: 4 });
    expect(recommendations.recommendations).toEqual([
      { clubId: club, bookId: "dune", memberId: alice.id, rating: 4, updatedAt: new Date("2026-12-08T10:00:00Z") },
    ]);
    expect(await members.displayNameOf(alice.id)).toBe("Alice");
  });

  it("replaces the Rating of a Book the Member already recommended, keeping one Recommendation (BR-001, FR-004)", async () => {
    await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 });
    const result = await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 2 });

    expect(result).toEqual({ kind: "rating_updated", book: expect.objectContaining({ id: "dune" }), rating: 2 });
    expect(recommendations.recommendations.map(({ memberId, rating }) => ({ memberId, rating }))).toEqual([{ memberId: alice.id, rating: 2 }]);
  });

  it("treats the same tap delivered twice as an update, so it is announced once (EDGE-001)", async () => {
    expect((await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 })).kind).toBe("recommended");
    expect((await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 })).kind).toBe("rating_updated");
    expect(recommendations.recommendations).toHaveLength(1);
  });

  it("reports a Book that isn't in the Club and saves nothing (FR-006, ADR 0004)", async () => {
    expect(await recommendBook.execute({ clubId: club, member: alice, bookId: "z", rating: 4 })).toEqual({ kind: "book_not_found" });
    expect(await recommendBook.execute({ clubId: club, member: alice, bookId: "gone", rating: 4 })).toEqual({ kind: "book_not_found" });
    expect(recommendations.recommendations).toEqual([]);
  });

  it("reports a Book removed between the lookup and the write, leaving no Recommendation behind", async () => {
    const findById = books.findById.bind(books);
    books.findById = async (clubId, bookId) => {
      const book = await findById(clubId, bookId);
      await books.remove(clubId, bookId);
      return book;
    };
    expect(await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 })).toEqual({ kind: "book_not_found" });
    expect(recommendations.recommendations).toEqual([]);
  });

  it("removes a Book's Recommendations with the Book (BR-005)", async () => {
    await recommendBook.execute({ clubId: club, member: alice, bookId: "dune", rating: 4 });
    await books.remove(club, "dune");
    expect(recommendations.recommendations).toEqual([]);
  });
});
