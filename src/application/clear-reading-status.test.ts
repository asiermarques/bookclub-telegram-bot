import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository, InMemoryReadingRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { ClearReadingStatus } from "./clear-reading-status.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const alice = toMemberId(1);
const bob = toMemberId(2);

describe("ClearReadingStatus (002 US-003)", () => {
  let readings: InMemoryReadingRepository;
  let books: InMemoryBookRepository;
  let clearReadingStatus: ClearReadingStatus;

  beforeEach(async () => {
    readings = new InMemoryReadingRepository();
    books = new InMemoryBookRepository(readings);
    clearReadingStatus = new ClearReadingStatus(books, readings);
    for (const [clubId, id] of [[club, "x"], [otherClub, "z"]] as const) {
      await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${id}`, addedBy: alice, addedAt: new Date(0) });
    }
    await readings.setStatus(club, alice, "x", "reading", new Date(0));
    await readings.setStatus(club, bob, "x", "finished", new Date(0));
    await readings.setStatus(otherClub, bob, "z", "reading", new Date(0));
  });

  const left = () => readings.readings.map((r) => `${r.clubId}:${r.memberId}:${r.bookId}`);

  it("removes only the Member's Reading on the Book", async () => {
    expect(await clearReadingStatus.execute({ clubId: club, memberId: bob, bookId: "x" })).toEqual({
      kind: "cleared",
      book: expect.objectContaining({ id: "x" }),
    });
    expect(left()).toEqual([`${club}:${alice}:x`, `${otherClub}:${bob}:z`]);
  });

  it("reports a Member without a Reading on the Book, idempotently", async () => {
    await clearReadingStatus.execute({ clubId: club, memberId: bob, bookId: "x" });
    expect(await clearReadingStatus.execute({ clubId: club, memberId: bob, bookId: "x" })).toEqual({
      kind: "no_reading",
      book: expect.objectContaining({ id: "x" }),
    });
  });

  it("reports a Book that isn't in the Club and clears nothing", async () => {
    expect(await clearReadingStatus.execute({ clubId: club, memberId: bob, bookId: "z" })).toEqual({ kind: "book_not_found" });
    expect(left()).toHaveLength(3);
  });
});
