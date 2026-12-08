import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository, InMemoryRecommendationRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { WithdrawRecommendation } from "./withdraw-recommendation.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const alice = toMemberId(1);
const bob = toMemberId(2);

describe("WithdrawRecommendation (008 US-002)", () => {
  let recommendations: InMemoryRecommendationRepository;
  let books: InMemoryBookRepository;
  let withdraw: WithdrawRecommendation;

  const ratings = () => recommendations.recommendations.map((r) => `${r.clubId}:${r.memberId}:${r.bookId}:${r.rating}`);

  beforeEach(async () => {
    recommendations = new InMemoryRecommendationRepository();
    books = new InMemoryBookRepository(undefined, recommendations);
    withdraw = new WithdrawRecommendation(books, recommendations);
    for (const clubId of [club, otherClub]) {
      await books.addIfAbsent({ clubId, id: "dune", canonicalUrl: "https://example.com/dune", addedBy: toMemberId(9), addedAt: new Date(0) });
    }
    await recommendations.recommend(club, alice, "dune", 4, new Date(0));
    await recommendations.recommend(club, bob, "dune", 2, new Date(0));
    await recommendations.recommend(otherClub, alice, "dune", 5, new Date(0));
  });

  it("deletes the recommender's own Recommendation of the Book, and only that one", async () => {
    const result = await withdraw.execute({ clubId: club, memberId: alice, recommenderId: alice, bookId: "dune" });

    expect(result).toEqual({ kind: "withdrawn", book: expect.objectContaining({ id: "dune" }) });
    expect(ratings()).toEqual([`${club}:${bob}:dune:2`, `${otherClub}:${alice}:dune:5`]);
  });

  it("changes nothing when someone else taps the recommender's button (BR-003)", async () => {
    expect(await withdraw.execute({ clubId: club, memberId: bob, recommenderId: alice, bookId: "dune" })).toEqual({ kind: "not_recommender" });
    expect(ratings()).toHaveLength(3);
  });

  it("says there is nothing to withdraw once it was withdrawn (idempotent)", async () => {
    await withdraw.execute({ clubId: club, memberId: alice, recommenderId: alice, bookId: "dune" });
    expect(await withdraw.execute({ clubId: club, memberId: alice, recommenderId: alice, bookId: "dune" })).toEqual({ kind: "nothing_to_withdraw", book: expect.objectContaining({ id: "dune" }) });
  });

  it("says the Book no longer exists when it was removed (EDGE-002), whoever taps", async () => {
    await books.remove(club, "dune");
    expect(await withdraw.execute({ clubId: club, memberId: alice, recommenderId: alice, bookId: "dune" })).toEqual({ kind: "book_not_found" });
    expect(await withdraw.execute({ clubId: club, memberId: bob, recommenderId: alice, bookId: "dune" })).toEqual({ kind: "book_not_found" });
  });
});
