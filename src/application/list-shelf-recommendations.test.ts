import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository, InMemoryMemberDirectory, InMemoryRecommendationRepository } from "../../test/support/in-memory.ts";
import { type ClubId, type MemberId, toClubId, toMemberId } from "../domain/club.ts";
import type { Rating } from "../domain/recommendation.ts";
import { ListShelfRecommendations, type ShelfRecommendationsPage } from "./list-shelf-recommendations.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const ana = toMemberId(1);
const luis = toMemberId(2);
const marta = toMemberId(3);

describe("Listing the Shelf's recommended Books (010 FR-003, FR-004)", () => {
  let recommendations: InMemoryRecommendationRepository;
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let listShelfRecommendations: ListShelfRecommendations;

  async function addBook(id: string, clubId: ClubId = club) {
    await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${clubId}/${id}`, addedBy: ana, addedAt: new Date(0) });
  }

  async function recommend(memberId: MemberId, bookId: string, rating: Rating, at: number, clubId: ClubId = club) {
    await recommendations.recommend(clubId, memberId, bookId, rating, new Date(at * 1000));
  }

  /** Each item of the page as "<book id> <average>/<count>: <member id>=<rating>,…". */
  const summary = (result: ShelfRecommendationsPage) =>
    result.kind === "page"
      ? result.bookRecommendations.map((r) => `${r.book.id} ${r.rating.average}/${r.rating.count}: ${r.recommenders.map((m) => `${m.id}=${m.rating}`).join(",")}`)
      : result.kind;

  beforeEach(() => {
    members = new InMemoryMemberDirectory();
    recommendations = new InMemoryRecommendationRepository(members);
    books = new InMemoryBookRepository(undefined, recommendations);
    listShelfRecommendations = new ListShelfRecommendations(recommendations, books);
  });

  it("lists the Club's recommended Books best rated first, then most recommended, then most recently changed, then by Book id", async () => {
    for (const id of ["dune", "emma", "ulysses", "solaris", "unread"]) await addBook(id);
    await addBook("elsewhere", otherClub);
    await recommend(ana, "dune", 4, 1);
    await recommend(luis, "dune", 5, 2);
    await recommend(marta, "emma", 5, 1);
    await recommend(ana, "ulysses", 5, 1);
    await recommend(luis, "ulysses", 4, 3);
    await recommend(ana, "solaris", 5, 1);
    await recommend(ana, "elsewhere", 5, 9, otherClub);

    expect(summary(await listShelfRecommendations.execute({ clubId: club, page: 0 }))).toEqual([
      "solaris 5/1: 1=5",
      "emma 5/1: 3=5",
      "ulysses 4.5/2: 1=5,2=4",
      "dune 4.5/2: 1=4,2=5",
    ]);
  });

  it("names the recommenders in the order they recommended, with their current Ratings", async () => {
    await members.record({ id: luis, displayName: "Luis" });
    await addBook("dune");
    await recommend(luis, "dune", 2, 1);
    await recommend(ana, "dune", 5, 2);
    await recommend(luis, "dune", 4, 3);

    const page = await listShelfRecommendations.execute({ clubId: club, page: 0 });
    expect(page.kind === "page" && page.bookRecommendations[0]?.recommenders).toEqual([
      { id: luis, displayName: "Luis", rating: 4 },
      { id: ana, displayName: null, rating: 5 },
    ]);
  });

  it("pages ten Books at a time and shows the last page for a page past the end", async () => {
    for (let n = 1; n <= 12; n++) {
      await addBook(`b${n}`);
      await recommend(ana, `b${n}`, 5, n);
    }
    expect(await listShelfRecommendations.execute({ clubId: club, page: 0 })).toMatchObject({ total: 12, page: 0, pageCount: 2 });
    expect(summary(await listShelfRecommendations.execute({ clubId: club, page: 5 }))).toEqual(["b2 5/1: 1=5", "b1 5/1: 1=5"]);
  });

  it("returns an empty page when no Book is recommended, and no_books for a Club without Books", async () => {
    expect(await listShelfRecommendations.execute({ clubId: club, page: 0 })).toEqual({ kind: "no_books" });
    await addBook("dune");
    expect(await listShelfRecommendations.execute({ clubId: club, page: 0 })).toEqual({ kind: "page", bookRecommendations: [], total: 0, page: 0, pageCount: 1 });
  });

  it("forgets withdrawn Recommendations and removed Books (EDGE-002)", async () => {
    await addBook("dune");
    await addBook("emma");
    await recommend(ana, "dune", 4, 1);
    await recommend(luis, "dune", 2, 2);
    await recommend(ana, "emma", 5, 1);
    await recommendations.withdraw(club, luis, "dune");
    await books.remove(club, "emma");

    expect(summary(await listShelfRecommendations.execute({ clubId: club, page: 0 }))).toEqual(["dune 4/1: 1=4"]);
  });
});
