import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1BookRepository } from "./d1-book-repository.ts";
import { D1ReadingRepository } from "./d1-reading-repository.ts";

const books = new D1BookRepository(env.DB);
const readings = new D1ReadingRepository(env.DB);
const alice = toMemberId(1);
const bob = toMemberId(2);

async function addBook(clubId: number, id: string) {
  await books.addIfAbsent({ clubId: toClubId(clubId), id, canonicalUrl: `https://example.com/${id}`, addedBy: alice, addedAt: new Date(0) });
}

async function readingsOf(clubId: number) {
  const { results } = await env.DB.prepare("SELECT * FROM readings WHERE chat_id = ? ORDER BY user_id, book_id").bind(clubId).all();
  return results;
}

describe("D1ReadingRepository.setStatus", () => {
  it("stores the Member's status on a Book of the Club", async () => {
    await addBook(-40, "b1");
    expect(await readings.setStatus(toClubId(-40), bob, "b1", "reading", new Date("2026-12-04T10:00:00Z"))).toBe(true);
    expect(await readingsOf(-40)).toEqual([
      { chat_id: -40, user_id: bob, book_id: "b1", status: "reading", updated_at: "2026-12-04T10:00:00.000Z" },
    ]);
  });

  it("replaces the Member's previous status, idempotently, keeping one row per Member and Book", async () => {
    await addBook(-41, "b1");
    await readings.setStatus(toClubId(-41), bob, "b1", "reading", new Date(1000));
    await readings.setStatus(toClubId(-41), alice, "b1", "want_to_read", new Date(1000));
    await readings.setStatus(toClubId(-41), bob, "b1", "finished", new Date(2000));
    await readings.setStatus(toClubId(-41), bob, "b1", "finished", new Date(2000));
    expect((await readingsOf(-41)).map((row) => [row.user_id, row.status, row.updated_at])).toEqual([
      [alice, "want_to_read", "1970-01-01T00:00:01.000Z"],
      [bob, "finished", "1970-01-01T00:00:02.000Z"],
    ]);
  });

  it("stores nothing for a Book that isn't in the Club", async () => {
    await addBook(-42, "b1");
    expect(await readings.setStatus(toClubId(-43), bob, "b1", "reading", new Date(0))).toBe(false);
    expect(await readings.setStatus(toClubId(-42), bob, "missing", "reading", new Date(0))).toBe(false);
    expect(await readingsOf(-42)).toEqual([]);
    expect(await readingsOf(-43)).toEqual([]);
  });

  it("rejects a status outside the four canonical values", async () => {
    await addBook(-44, "b1");
    await expect(
      env.DB.prepare("INSERT INTO readings (chat_id, user_id, book_id, status, updated_at) VALUES (-44, 2, 'b1', 'paused', '')").run(),
    ).rejects.toThrow(/CHECK constraint/);
  });
});

describe("D1ReadingRepository.clearStatus (US-003)", () => {
  it("deletes only the Member's Reading on the Book, in this Club, idempotently", async () => {
    await addBook(-47, "b1");
    await addBook(-48, "b1");
    await readings.setStatus(toClubId(-47), bob, "b1", "reading", new Date(0));
    await readings.setStatus(toClubId(-47), alice, "b1", "reading", new Date(0));
    await readings.setStatus(toClubId(-48), bob, "b1", "reading", new Date(0));

    expect(await readings.clearStatus(toClubId(-47), bob, "b1")).toBe(true);
    expect(await readings.clearStatus(toClubId(-47), bob, "b1")).toBe(false);

    expect((await readingsOf(-47)).map((row) => row.user_id)).toEqual([alice]);
    expect(await readingsOf(-48)).toHaveLength(1);
  });
});

describe("D1BookRepository.remove with Readings (001 BR-005)", () => {
  it("removes the Book's Readings and only those", async () => {
    await addBook(-45, "b1");
    await addBook(-45, "b2");
    await addBook(-46, "b1");
    await readings.setStatus(toClubId(-45), bob, "b1", "reading", new Date(0));
    await readings.setStatus(toClubId(-45), alice, "b1", "finished", new Date(0));
    await readings.setStatus(toClubId(-45), bob, "b2", "reading", new Date(0));
    await readings.setStatus(toClubId(-46), bob, "b1", "reading", new Date(0));

    expect(await books.remove(toClubId(-45), "b1")).toBe(true);

    expect((await readingsOf(-45)).map((row) => row.book_id)).toEqual(["b2"]);
    expect(await readingsOf(-46)).toHaveLength(1);
  });
});
