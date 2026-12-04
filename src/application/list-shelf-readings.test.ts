import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBookRepository, InMemoryMemberDirectory, InMemoryReadingRepository } from "../../test/support/in-memory.ts";
import { type ClubId, type MemberId, toClubId, toMemberId } from "../domain/club.ts";
import type { ReadingStatus } from "../domain/reading.ts";
import { ListShelfReadings, type ShelfReadingsPage } from "./list-shelf-readings.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);
const ana = toMemberId(1);
const luis = toMemberId(2);
const marta = toMemberId(3);
const pedro = toMemberId(4);

describe("Listing the Shelf's Readings (003 US-002, US-003, US-004)", () => {
  let readings: InMemoryReadingRepository;
  let books: InMemoryBookRepository;
  let members: InMemoryMemberDirectory;
  let listShelfReadings: ListShelfReadings;

  async function addBook(id: string, clubId: ClubId = club) {
    await books.addIfAbsent({ clubId, id, canonicalUrl: `https://example.com/${clubId}/${id}`, addedBy: ana, addedAt: new Date(0) });
  }

  async function set(memberId: MemberId, bookId: string, status: ReadingStatus, at: number, clubId: ClubId = club) {
    await readings.setStatus(clubId, memberId, bookId, status, new Date(at * 1000));
  }

  /** Each item of the page as "<status> <book id>: <member ids>". */
  const summary = (result: ShelfReadingsPage) =>
    result.kind === "page" ? result.bookReadings.map((r) => `${r.status} ${r.book.id}: ${r.members.map((m) => m.id).join(",")}`) : result.kind;

  beforeEach(() => {
    members = new InMemoryMemberDirectory();
    readings = new InMemoryReadingRepository(members);
    books = new InMemoryBookRepository(readings);
    listShelfReadings = new ListShelfReadings(readings, books);
  });

  it("lists who is reading, then who wants to read, each Book once per status with its Members", async () => {
    for (const id of ["a", "b", "c"]) await addBook(id);
    await set(ana, "a", "reading", 1);
    await set(luis, "a", "reading", 2);
    await set(marta, "b", "want_to_read", 3);
    await set(pedro, "c", "finished", 4);

    const result = await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 0 });
    expect(result).toMatchObject({ kind: "page", view: "reading_now", total: 2, page: 0, pageCount: 1 });
    expect(summary(result)).toEqual([`reading a: ${ana},${luis}`, `want_to_read b: ${marta}`]);
  });

  it("lists who finished, then who abandoned, in the History view", async () => {
    for (const id of ["a", "b", "c"]) await addBook(id);
    await set(ana, "a", "reading", 1);
    await set(luis, "c", "abandoned", 2);
    await set(marta, "b", "finished", 3);

    expect(summary(await listShelfReadings.execute({ clubId: club, view: "history", page: 0 }))).toEqual([`finished b: ${marta}`, `abandoned c: ${luis}`]);
  });

  it("puts the most recently updated Book first within a status, and Members in the order they set it", async () => {
    for (const id of ["a", "b", "c"]) await addBook(id);
    await set(luis, "a", "reading", 1);
    await set(ana, "b", "reading", 2);
    await set(marta, "c", "reading", 2);
    await set(ana, "a", "reading", 3);

    expect(summary(await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 0 }))).toEqual([
      `reading a: ${luis},${ana}`,
      `reading c: ${marta}`,
      `reading b: ${ana}`,
    ]);
  });

  it("names the Members from the member directory, or null when unknown", async () => {
    await addBook("a");
    await members.record({ id: ana, displayName: "Ana" });
    await set(ana, "a", "reading", 1);
    await set(luis, "a", "reading", 2);

    const result = await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 0 });
    expect(result.kind === "page" && result.bookReadings[0]?.members).toEqual([
      { id: ana, displayName: "Ana" },
      { id: luis, displayName: null },
    ]);
  });

  it("pages 10 items at a time and clamps a page that no longer exists to the last one", async () => {
    for (let n = 1; n <= 23; n++) {
      await addBook(`b${n}`);
      await set(ana, `b${n}`, "reading", n);
    }
    const second = await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 1 });
    expect(second).toMatchObject({ total: 23, page: 1, pageCount: 3 });
    expect(summary(second)[0]).toBe(`reading b13: ${ana}`);

    const beyond = await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 9 });
    expect(beyond).toMatchObject({ page: 2, pageCount: 3 });
    expect(summary(beyond)).toEqual([`reading b3: ${ana}`, `reading b2: ${ana}`, `reading b1: ${ana}`]);
  });

  it("only lists Readings of the given Club", async () => {
    await addBook("a");
    await addBook("x", otherClub);
    await set(ana, "a", "reading", 1);
    await set(ana, "x", "reading", 2, otherClub);

    expect(summary(await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 0 }))).toEqual([`reading a: ${ana}`]);
  });

  it("returns a single empty page when the Club has Books but no Readings in the view", async () => {
    await addBook("a");
    await set(ana, "a", "finished", 1);
    expect(await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 3 })).toEqual({
      kind: "page",
      view: "reading_now",
      bookReadings: [],
      total: 0,
      page: 0,
      pageCount: 1,
    });
  });

  it("says the Club has no Books when it has none", async () => {
    expect(await listShelfReadings.execute({ clubId: club, view: "history", page: 0 })).toEqual({ kind: "no_books" });
  });

  it("forgets a removed Book's Readings", async () => {
    await addBook("a");
    await set(ana, "a", "reading", 1);
    await books.remove(club, "a");
    expect(await listShelfReadings.execute({ clubId: club, view: "reading_now", page: 0 })).toEqual({ kind: "no_books" });
  });
});
