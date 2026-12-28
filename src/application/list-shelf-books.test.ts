import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository, InMemoryMemberDirectory, InMemoryRecommendationRepository } from "../../test/support/in-memory.ts";
import { type ClubId, type MemberId, toClubId, toMemberId } from "../domain/club.ts";
import { ListShelfBooks, SHELF_PAGE_SIZE } from "./list-shelf-books.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const alice = toMemberId(1);
const bob = toMemberId(2);

describe("Listing the Shelf's Books (005 US-001)", () => {
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let recommendations: InMemoryRecommendationRepository;
  let listShelfBooks: ListShelfBooks;

  async function add(clubId: ClubId, n: number, addedBy: MemberId = alice, addedAt = new Date(n * 1000)) {
    await books.addIfAbsent({ clubId, id: `b${n}`, canonicalUrl: `https://example.com/${n}`, addedBy, addedAt });
  }

  beforeEach(() => {
    recommendations = new InMemoryRecommendationRepository();
    books = new InMemoryBookRepository(undefined, recommendations);
    members = new InMemoryMemberDirectory();
    listShelfBooks = new ListShelfBooks(books, members, recommendations);
  });

  it("returns the first page of the Club's Books, most recently added first", async () => {
    for (let n = 1; n <= 23; n++) await add(club, n);
    const page = await listShelfBooks.execute({ clubId: club, page: 0 });

    expect(SHELF_PAGE_SIZE).toBe(10);
    expect(page).toMatchObject({ total: 23, page: 0, pageCount: 3 });
    expect(page.books.map((book) => book.id)).toEqual(["b23", "b22", "b21", "b20", "b19", "b18", "b17", "b16", "b15", "b14"]);
  });

  it("keeps a stable order for Books added at the same moment", async () => {
    for (const n of [1, 3, 2]) await add(club, n, alice, new Date(0));
    const page = await listShelfBooks.execute({ clubId: club, page: 0 });
    expect(page.books.map((book) => book.id)).toEqual(["b3", "b2", "b1"]);
  });

  it("only counts and lists Books of the given Club", async () => {
    await add(club, 1);
    await add(otherClub, 2);
    const page = await listShelfBooks.execute({ clubId: club, page: 0 });
    expect(page).toMatchObject({ total: 1, pageCount: 1 });
    expect(page.books.map((book) => book.id)).toEqual(["b1"]);
  });

  it("returns a single empty page for a Club without Books", async () => {
    expect(await listShelfBooks.execute({ clubId: club, page: 0 })).toEqual({
      books: [],
      ratings: new Map(),
      total: 0,
      page: 0,
      pageCount: 1,
      addedBy: null,
    });
  });

  it("gives the Rating summary of each Book on the page that has Recommendations, in this Club only (010 FR-001)", async () => {
    for (let n = 1; n <= 12; n++) await add(club, n);
    await add(otherClub, 13);
    await recommendations.recommend(club, alice, "b12", 4, new Date(0));
    await recommendations.recommend(club, bob, "b12", 5, new Date(0));
    await recommendations.recommend(club, alice, "b1", 3, new Date(0));
    await recommendations.recommend(otherClub, alice, "b13", 1, new Date(0));

    expect([...(await listShelfBooks.execute({ clubId: club, page: 0 })).ratings]).toEqual([["b12", { average: 4.5, count: 2 }]]);
    expect([...(await listShelfBooks.execute({ clubId: club, page: 1 })).ratings]).toEqual([["b1", { average: 3, count: 1 }]]);
  });

  it("returns any page, and the last page for a page past the end (005 US-002)", async () => {
    for (let n = 1; n <= 23; n++) await add(club, n);
    const second = await listShelfBooks.execute({ clubId: club, page: 1 });
    expect(second.books.map((book) => book.id)).toEqual(["b13", "b12", "b11", "b10", "b9", "b8", "b7", "b6", "b5", "b4"]);

    const pastTheEnd = await listShelfBooks.execute({ clubId: club, page: 7 });
    expect(pastTheEnd).toMatchObject({ page: 2, pageCount: 3 });
    expect(pastTheEnd.books.map((book) => book.id)).toEqual(["b3", "b2", "b1"]);

    expect(await listShelfBooks.execute({ clubId: club, page: -1 })).toMatchObject({ page: 0 });
  });

  it("lists only the Books a Member added in this Club, with their name (005 US-003)", async () => {
    await members.record({ id: bob, displayName: "Bob" });
    for (let n = 1; n <= 12; n++) await add(club, n, n % 3 === 0 ? alice : bob);
    await add(otherClub, 13, bob);

    const first = await listShelfBooks.execute({ clubId: club, page: 0, addedBy: bob });
    expect(first).toMatchObject({ total: 8, page: 0, pageCount: 1, addedBy: { id: bob, displayName: "Bob" } });
    expect(first.books.map((book) => book.id)).toEqual(["b11", "b10", "b8", "b7", "b5", "b4", "b2", "b1"]);
  });

  it("pages a Member's Books and has no name for a Member the directory doesn't know", async () => {
    for (let n = 1; n <= 12; n++) await add(club, n, alice);
    const second = await listShelfBooks.execute({ clubId: club, page: 1, addedBy: alice });
    expect(second).toMatchObject({ total: 12, page: 1, pageCount: 2, addedBy: { id: alice, displayName: null } });
    expect(second.books.map((book) => book.id)).toEqual(["b2", "b1"]);
  });
});
