import { beforeEach, describe, expect, it } from "vitest";
import { fixedClock, InMemoryBookRepository, InMemoryMemberDirectory, InMemoryReadingRepository } from "../../test/support/in-memory.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { SetReadingStatus } from "./set-reading-status.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const bob = { id: toMemberId(2), displayName: "Bob" };

describe("SetReadingStatus (002 US-001, US-002)", () => {
  let readings: InMemoryReadingRepository;
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let setReadingStatus: SetReadingStatus;

  beforeEach(async () => {
    readings = new InMemoryReadingRepository();
    books = new InMemoryBookRepository(readings);
    members = new InMemoryMemberDirectory();
    setReadingStatus = new SetReadingStatus(books, readings, members, fixedClock("2026-12-04T10:00:00Z"));
    for (const [clubId, id] of [[club, "x"], [otherClub, "z"]] as const) {
      await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${id}`, addedBy: toMemberId(1), addedAt: new Date(0) });
    }
  });

  it("sets the Member's status on a Book of the Club and records the Member", async () => {
    const result = await setReadingStatus.execute({ clubId: club, member: bob, bookId: "x", status: "reading" });

    expect(result).toEqual({ kind: "set", book: expect.objectContaining({ id: "x" }), status: "reading" });
    expect(readings.readings).toEqual([
      { clubId: club, memberId: bob.id, bookId: "x", status: "reading", updatedAt: new Date("2026-12-04T10:00:00Z") },
    ]);
    expect(await members.displayNameOf(bob.id)).toBe("Bob");
  });

  it("replaces the Member's previous status on the Book (BR-001)", async () => {
    await setReadingStatus.execute({ clubId: club, member: bob, bookId: "x", status: "reading" });
    await setReadingStatus.execute({ clubId: club, member: bob, bookId: "x", status: "finished" });
    expect(readings.readings.map(({ memberId, bookId, status }) => ({ memberId, bookId, status }))).toEqual([
      { memberId: bob.id, bookId: "x", status: "finished" },
    ]);
  });

  it("reports a Book that isn't in the Club and stores nothing (BR-003)", async () => {
    expect(await setReadingStatus.execute({ clubId: club, member: bob, bookId: "z", status: "reading" })).toEqual({ kind: "book_not_found" });
    expect(await setReadingStatus.execute({ clubId: club, member: bob, bookId: "gone", status: "reading" })).toEqual({ kind: "book_not_found" });
    expect(readings.readings).toEqual([]);
  });

  it("reports a Book removed between the lookup and the write, leaving no Reading behind", async () => {
    const findById = books.findById.bind(books);
    books.findById = async (clubId, bookId) => {
      const book = await findById(clubId, bookId);
      await books.remove(clubId, bookId);
      return book;
    };
    expect(await setReadingStatus.execute({ clubId: club, member: bob, bookId: "x", status: "reading" })).toEqual({ kind: "book_not_found" });
    expect(readings.readings).toEqual([]);
  });
});
