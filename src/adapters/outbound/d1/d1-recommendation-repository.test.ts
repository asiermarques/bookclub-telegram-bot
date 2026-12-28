import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1BookRepository } from "./d1-book-repository.ts";
import { D1ClubMigration } from "./d1-club-migration.ts";
import { D1MemberDirectory } from "./d1-member-directory.ts";
import { D1RecommendationRepository } from "./d1-recommendation-repository.ts";

const books = new D1BookRepository(env.DB);
const recommendations = new D1RecommendationRepository(env.DB);
const migration = new D1ClubMigration(env.DB);
const alice = toMemberId(1);
const bob = toMemberId(2);

async function addBook(clubId: number, id: string, url = `https://example.com/${id}`) {
  await books.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: url, addedBy: alice, addedAt: new Date(0) });
}

async function recommendationsOf(clubId: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT user_id, book_id, rating FROM recommendations WHERE chat_id = ? ORDER BY book_id, user_id")
    .bind(clubId)
    .all<{ user_id: number; book_id: string; rating: number }>();
  return results.map((row) => `${row.user_id}:${row.book_id}:${row.rating}`);
}

describe("D1RecommendationRepository.recommend (008 US-001)", () => {
  it("creates the Member's Recommendation of a Book of the Club, with its Rating and times", async () => {
    await addBook(-60, "b1");
    expect(await recommendations.recommend(toClubId(-60), bob, "b1", 4, new Date("2026-12-08T10:00:00Z"))).toBe("created");
    const row = await env.DB.prepare("SELECT * FROM recommendations WHERE chat_id = -60").first();
    expect(row).toEqual({ chat_id: -60, book_id: "b1", user_id: bob, rating: 4, created_at: "2026-12-08T10:00:00.000Z", updated_at: "2026-12-08T10:00:00.000Z" });
  });

  it("updates the Rating of an existing Recommendation, keeping one row per Member and Book (BR-001)", async () => {
    await addBook(-61, "b1");
    await recommendations.recommend(toClubId(-61), bob, "b1", 4, new Date(1000));
    await recommendations.recommend(toClubId(-61), alice, "b1", 5, new Date(1000));
    expect(await recommendations.recommend(toClubId(-61), bob, "b1", 2, new Date(2000))).toBe("updated");
    expect(await recommendations.recommend(toClubId(-61), bob, "b1", 2, new Date(2000))).toBe("updated");

    expect(await recommendationsOf(-61)).toEqual([`${alice}:b1:5`, `${bob}:b1:2`]);
    const row = await env.DB.prepare("SELECT created_at, updated_at FROM recommendations WHERE chat_id = -61 AND user_id = ?").bind(bob).first();
    expect(row).toEqual({ created_at: "1970-01-01T00:00:01.000Z", updated_at: "1970-01-01T00:00:02.000Z" });
  });

  it("creates only one Recommendation when the same one is saved twice at once (EDGE-001)", async () => {
    await addBook(-62, "b1");
    const outcomes = await Promise.all([
      recommendations.recommend(toClubId(-62), bob, "b1", 4, new Date(0)),
      recommendations.recommend(toClubId(-62), bob, "b1", 4, new Date(0)),
    ]);
    expect(outcomes.sort()).toEqual(["created", "updated"]);
    expect(await recommendationsOf(-62)).toEqual([`${bob}:b1:4`]);
  });

  it("stores nothing for a Book that isn't in the Club (ADR 0004)", async () => {
    await addBook(-63, "b1");
    expect(await recommendations.recommend(toClubId(-64), bob, "b1", 4, new Date(0))).toBe("book_not_found");
    expect(await recommendations.recommend(toClubId(-63), bob, "missing", 4, new Date(0))).toBe("book_not_found");
    expect(await recommendationsOf(-63)).toEqual([]);
    expect(await recommendationsOf(-64)).toEqual([]);
  });

  it.each([0, 6])("rejects a Rating of %i (BR-002)", async (rating) => {
    await expect(
      env.DB.prepare("INSERT INTO recommendations (chat_id, book_id, user_id, rating, created_at, updated_at) VALUES (-65, 'b1', 2, ?, '', '')").bind(rating).run(),
    ).rejects.toThrow(/CHECK constraint/);
  });
});

describe("D1RecommendationRepository.withdraw (008 US-002)", () => {
  it("deletes only the Member's Recommendation of the Book, in this Club, idempotently", async () => {
    await addBook(-72, "b1");
    await addBook(-73, "b1");
    await recommendations.recommend(toClubId(-72), bob, "b1", 4, new Date(0));
    await recommendations.recommend(toClubId(-72), alice, "b1", 3, new Date(0));
    await recommendations.recommend(toClubId(-73), bob, "b1", 5, new Date(0));

    expect(await recommendations.withdraw(toClubId(-72), bob, "b1")).toBe(true);
    expect(await recommendations.withdraw(toClubId(-72), bob, "b1")).toBe(false);

    expect(await recommendationsOf(-72)).toEqual([`${alice}:b1:3`]);
    expect(await recommendationsOf(-73)).toEqual([`${bob}:b1:5`]);
  });

  it("makes the next Recommendation of the Book a first one again (RISK-002)", async () => {
    await addBook(-74, "b1");
    await recommendations.recommend(toClubId(-74), bob, "b1", 4, new Date(0));
    await recommendations.withdraw(toClubId(-74), bob, "b1");
    expect(await recommendations.recommend(toClubId(-74), bob, "b1", 2, new Date(0))).toBe("created");
  });
});

describe("D1BookRepository.remove with Recommendations (008 BR-005)", () => {
  it("removes the Book's Recommendations and only those", async () => {
    await addBook(-66, "b1");
    await addBook(-66, "b2");
    await addBook(-67, "b1");
    await recommendations.recommend(toClubId(-66), bob, "b1", 4, new Date(0));
    await recommendations.recommend(toClubId(-66), alice, "b1", 3, new Date(0));
    await recommendations.recommend(toClubId(-66), bob, "b2", 5, new Date(0));
    await recommendations.recommend(toClubId(-67), bob, "b1", 1, new Date(0));

    expect(await books.remove(toClubId(-66), "b1")).toBe(true);

    expect(await recommendationsOf(-66)).toEqual([`${bob}:b2:5`]);
    expect(await recommendationsOf(-67)).toEqual([`${bob}:b1:1`]);
  });
});

describe("D1ClubMigration.moveClub with Recommendations (008)", () => {
  it("moves the Club's Recommendations with their Books, idempotently", async () => {
    await addBook(-68, "b1");
    await recommendations.recommend(toClubId(-68), bob, "b1", 4, new Date(0));
    await migration.moveClub(toClubId(-68), toClubId(-69));
    await migration.moveClub(toClubId(-68), toClubId(-69));
    expect(await recommendationsOf(-68)).toEqual([]);
    expect(await recommendationsOf(-69)).toEqual([`${bob}:b1:4`]);
  });

  it("drops the Recommendations of a Book the new Club already had", async () => {
    await addBook(-70, "b1", "https://example.com/same");
    await addBook(-71, "b9", "https://example.com/same");
    await recommendations.recommend(toClubId(-70), bob, "b1", 4, new Date(0));
    await recommendations.recommend(toClubId(-71), alice, "b9", 2, new Date(0));
    await migration.moveClub(toClubId(-70), toClubId(-71));
    expect(await recommendationsOf(-70)).toEqual([]);
    expect(await recommendationsOf(-71)).toEqual([`${alice}:b9:2`]);
  });
});

describe("D1RecommendationRepository Shelf reads (010)", () => {
  const carol = toMemberId(3);

  it("summarizes the Ratings of the given Books of the Club only (FR-001, BR-001)", async () => {
    await addBook(-80, "b1");
    await addBook(-80, "b2");
    await addBook(-80, "b3");
    await addBook(-81, "b1");
    await recommendations.recommend(toClubId(-80), alice, "b1", 4, new Date(0));
    await recommendations.recommend(toClubId(-80), bob, "b1", 5, new Date(0));
    await recommendations.recommend(toClubId(-80), bob, "b2", 2, new Date(0));
    await recommendations.recommend(toClubId(-81), alice, "b1", 1, new Date(0));

    const ratings = await recommendations.ratingsOf(toClubId(-80), ["b1", "b3"]);
    expect([...ratings]).toEqual([["b1", { average: 4.5, count: 2 }]]);
    expect(await recommendations.ratingsOf(toClubId(-80), [])).toEqual(new Map());
  });

  it("counts and pages the Club's recommended Books, best rated first, with the recommenders' names (FR-003)", async () => {
    await new D1MemberDirectory(env.DB).record({ id: alice, displayName: "Alice" }, new Date(0));
    for (const id of ["b1", "b2", "b3", "b4", "b5"]) await addBook(-82, id);
    await addBook(-83, "b1");
    // b1: 4.5 (2) · b2: 5.0 (1) · b3: 4.5 (2), changed later than b1 · b4: 4.5 (1) · b5: none.
    await recommendations.recommend(toClubId(-82), bob, "b1", 5, new Date(2000));
    await recommendations.recommend(toClubId(-82), alice, "b1", 4, new Date(1000));
    await recommendations.recommend(toClubId(-82), carol, "b2", 5, new Date(1000));
    await recommendations.recommend(toClubId(-82), alice, "b3", 5, new Date(1000));
    await recommendations.recommend(toClubId(-82), bob, "b3", 4, new Date(3000));
    await recommendations.recommend(toClubId(-82), alice, "b4", 5, new Date(1000));
    await recommendations.recommend(toClubId(-82), alice, "b4", 4, new Date(1500));
    await recommendations.recommend(toClubId(-83), alice, "b1", 1, new Date(9000));

    expect(await recommendations.countRecommendedBooks(toClubId(-82))).toBe(4);
    const all = await recommendations.listRecommendedBooks(toClubId(-82), { offset: 0, limit: 10 });
    expect(all.map(({ book, rating }) => `${book.id}:${rating.average}:${rating.count}`)).toEqual(["b2:5:1", "b3:4.5:2", "b1:4.5:2", "b4:4:1"]);
    expect(all[2]?.recommenders).toEqual([
      { id: alice, displayName: "Alice", rating: 4 },
      { id: bob, displayName: null, rating: 5 },
    ]);
    expect(all[0]?.book).toMatchObject({ id: "b2", canonicalUrl: "https://example.com/b2" });

    const second = await recommendations.listRecommendedBooks(toClubId(-82), { offset: 1, limit: 2 });
    expect(second.map(({ book }) => book.id)).toEqual(["b3", "b1"]);
    expect(await recommendations.listRecommendedBooks(toClubId(-82), { offset: 4, limit: 10 })).toEqual([]);
  });

  it("forgets withdrawn Recommendations and Books with none left (EDGE-002)", async () => {
    await addBook(-84, "b1");
    await recommendations.recommend(toClubId(-84), alice, "b1", 4, new Date(0));
    await recommendations.withdraw(toClubId(-84), alice, "b1");
    expect(await recommendations.countRecommendedBooks(toClubId(-84))).toBe(0);
    expect(await recommendations.ratingsOf(toClubId(-84), ["b1"])).toEqual(new Map());
  });
});
