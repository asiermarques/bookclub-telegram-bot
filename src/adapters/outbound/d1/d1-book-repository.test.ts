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
