import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1BookRepository } from "./d1-book-repository.ts";

const repo = new D1BookRepository(env.DB);
const alice = toMemberId(1);

function newBook(clubId: number, id: string, canonicalUrl = "https://example.com/books/1") {
  return { clubId: toClubId(clubId), id, canonicalUrl, addedBy: alice, addedAt: new Date("2026-12-02T10:00:00Z") };
}

describe("D1BookRepository.addIfAbsent", () => {
  it("creates a pending Book and returns it", async () => {
    const { book, created } = await repo.addIfAbsent(newBook(-10, "b1"));
    expect(created).toBe(true);
    expect(book).toEqual({
      clubId: -10,
      id: "b1",
      canonicalUrl: "https://example.com/books/1",
      title: null,
      author: null,
      coverUrl: null,
      isbn: null,
      metadataStatus: "pending",
      addedBy: alice,
      addedAt: new Date("2026-12-02T10:00:00Z"),
    });
  });

  it("returns the existing Book instead of creating a second one with the same canonical URL", async () => {
    await repo.addIfAbsent(newBook(-11, "b1"));
    const { book, created } = await repo.addIfAbsent(newBook(-11, "b2"));
    expect(created).toBe(false);
    expect(book.id).toBe("b1");
  });

  it("isolates Clubs: the same link in another Club is a separate Book", async () => {
    await repo.addIfAbsent(newBook(-12, "b1"));
    const { book, created } = await repo.addIfAbsent(newBook(-13, "b1"));
    expect(created).toBe(true);
    expect(book.clubId).toBe(-13);
  });
});

const dune = { title: "Dune", author: "Frank Herbert", coverUrl: "https://covers.example.com/d.jpg", isbn: "9780441172719" };

describe("D1BookRepository metadata", () => {
  it("saves metadata and status, and finds the Book by id and by ISBN within its Club only", async () => {
    await repo.addIfAbsent(newBook(-30, "b1"));
    const saved = await repo.saveMetadata(toClubId(-30), "b1", dune, "extracted");

    expect(saved).toMatchObject({ ...dune, metadataStatus: "extracted" });
    expect(await repo.findById(toClubId(-30), "b1")).toEqual(saved);
    expect(await repo.findByIsbn(toClubId(-30), dune.isbn)).toEqual(saved);
    expect(await repo.findById(toClubId(-31), "b1")).toBeNull();
    expect(await repo.findByIsbn(toClubId(-31), dune.isbn)).toBeNull();
  });

  it("returns null when saving metadata for a missing Book", async () => {
    expect(await repo.saveMetadata(toClubId(-32), "missing", dune, "extracted")).toBeNull();
  });

  it("enforces one Book per ISBN within a Club", async () => {
    await repo.addIfAbsent(newBook(-33, "b1", "https://example.com/1"));
    await repo.addIfAbsent(newBook(-33, "b2", "https://example.com/2"));
    await repo.saveMetadata(toClubId(-33), "b1", dune, "extracted");
    await expect(repo.saveMetadata(toClubId(-33), "b2", dune, "extracted")).rejects.toThrow(/UNIQUE/);
  });

  it("removes a Book only from its own Club", async () => {
    await repo.addIfAbsent(newBook(-34, "b1"));
    await repo.addIfAbsent(newBook(-35, "b1"));

    expect(await repo.remove(toClubId(-34), "b1")).toBe(true);
    expect(await repo.remove(toClubId(-34), "b1")).toBe(false);
    expect(await repo.findById(toClubId(-34), "b1")).toBeNull();
    expect(await repo.findById(toClubId(-35), "b1")).not.toBeNull();
  });
});

describe("D1BookRepository details requests", () => {
  it("finds a Book by the details request linked to it, within its Club only", async () => {
    await repo.addIfAbsent(newBook(-40, "b1"));
    await repo.linkDetailsRequest(toClubId(-40), "b1", 555);

    expect((await repo.findByDetailsRequest(toClubId(-40), 555))?.id).toBe("b1");
    expect(await repo.findByDetailsRequest(toClubId(-40), 556)).toBeNull();
    expect(await repo.findByDetailsRequest(toClubId(-41), 555)).toBeNull();
  });
});

describe("D1BookRepository.listAddedBy", () => {
  it("lists the Books a Member added in one Club, oldest first", async () => {
    const bob = toMemberId(2);
    await repo.addIfAbsent({ ...newBook(-50, "b2", "https://example.com/2"), addedAt: new Date("2026-12-02T11:00:00Z") });
    await repo.addIfAbsent({ ...newBook(-50, "b1", "https://example.com/1"), addedAt: new Date("2026-12-02T10:00:00Z") });
    await repo.addIfAbsent({ ...newBook(-50, "b3", "https://example.com/3"), addedBy: bob });
    await repo.addIfAbsent(newBook(-51, "b4", "https://example.com/4"));

    expect((await repo.listAddedBy(toClubId(-50), alice)).map((book) => book.id)).toEqual(["b1", "b2"]);
  });
});

describe("D1BookRepository Shelf queries (005)", () => {
  async function add(clubId: number, id: string, addedAt: string, addedBy = alice) {
    await repo.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: `https://example.com/${id}`, addedBy, addedAt: new Date(addedAt) });
  }

  it("counts and pages a Club's Books, most recently added first, ties broken by id", async () => {
    await add(-70, "a", "2026-12-01T00:00:00Z");
    await add(-70, "c", "2026-12-03T00:00:00Z");
    await add(-70, "b", "2026-12-03T00:00:00Z");
    await add(-70, "d", "2026-12-02T00:00:00Z");
    await add(-71, "z", "2026-12-04T00:00:00Z");

    expect(await repo.countBooks(toClubId(-70))).toBe(4);
    const ids = async (offset: number, limit: number) =>
      (await repo.listNewestFirst(toClubId(-70), { offset, limit })).map((book) => book.id);
    expect(await ids(0, 3)).toEqual(["c", "b", "d"]);
    expect(await ids(3, 3)).toEqual(["a"]);
    expect(await repo.countBooks(toClubId(-72))).toBe(0);
    expect(await repo.listNewestFirst(toClubId(-72), { offset: 0, limit: 10 })).toEqual([]);
  });
});

describe("D1BookRepository Shelf queries for one Member (005 US-003)", () => {
  it("counts and pages only the Books a Member added in the Club", async () => {
    const bob = toMemberId(2);
    const add = (clubId: number, id: string, day: number, addedBy = alice) =>
      repo.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: `https://example.com/${id}`, addedBy, addedAt: new Date(Date.UTC(2026, 11, day)) });
    await add(-80, "a1", 1);
    await add(-80, "b1", 2, bob);
    await add(-80, "a2", 3);
    await add(-80, "a3", 4);
    await add(-81, "a4", 5);

    expect(await repo.countBooks(toClubId(-80), alice)).toBe(3);
    expect(await repo.countBooks(toClubId(-80), bob)).toBe(1);
    const ids = async (offset: number) =>
      (await repo.listNewestFirst(toClubId(-80), { offset, limit: 2, addedBy: alice })).map((book) => book.id);
    expect(await ids(0)).toEqual(["a3", "a2"]);
    expect(await ids(2)).toEqual(["a1"]);
  });
});
