import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1AddBookDialogs } from "./d1-add-book-dialogs.ts";
import { D1BookRepository } from "./d1-book-repository.ts";
import { D1ClubAuthorizations } from "./d1-club-authorizations.ts";
import { D1ClubMigration } from "./d1-club-migration.ts";
import { D1ReadingRepository } from "./d1-reading-repository.ts";

const books = new D1BookRepository(env.DB);
const migration = new D1ClubMigration(env.DB);
const authorizations = new D1ClubAuthorizations(env.DB);
const readings = new D1ReadingRepository(env.DB);
const dialogs = new D1AddBookDialogs(env.DB);

async function readingsOf(clubId: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT user_id, book_id, status FROM readings WHERE chat_id = ? ORDER BY book_id, user_id")
    .bind(clubId)
    .all<{ user_id: number; book_id: string; status: string }>();
  return results.map((row) => `${row.user_id}:${row.book_id}:${row.status}`);
}

async function authorizedBy(chatId: number): Promise<number | null> {
  return env.DB.prepare("SELECT authorized_by FROM club_authorizations WHERE chat_id = ?").bind(chatId).first<number>("authorized_by");
}

async function add(clubId: number, id: string, url: string) {
  await books.addIfAbsent({
    clubId: toClubId(clubId),
    id,
    canonicalUrl: url,
    addedBy: toMemberId(1),
    addedAt: new Date("2026-12-02T10:00:00Z"),
  });
}

async function urlsOf(clubId: number): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT canonical_url FROM books WHERE chat_id = ? ORDER BY canonical_url")
    .bind(clubId)
    .all<{ canonical_url: string }>();
  return results.map((row) => row.canonical_url);
}

describe("D1ClubMigration.moveClub", () => {
  it("moves every Book of the old Club to the new one and leaves none behind", async () => {
    await add(-20, "b1", "https://example.com/1");
    await add(-20, "b2", "https://example.com/2");
    await add(-21, "b3", "https://example.com/other-club");

    await migration.moveClub(toClubId(-20), toClubId(-22));

    expect(await urlsOf(-20)).toEqual([]);
    expect(await urlsOf(-22)).toEqual(["https://example.com/1", "https://example.com/2"]);
    expect(await urlsOf(-21)).toEqual(["https://example.com/other-club"]);
  });

  it("is idempotent", async () => {
    await add(-23, "b1", "https://example.com/1");
    await migration.moveClub(toClubId(-23), toClubId(-24));
    await migration.moveClub(toClubId(-23), toClubId(-24));
    expect(await urlsOf(-24)).toEqual(["https://example.com/1"]);
  });

  it("moves the Club's authorization, idempotently (004 US-002)", async () => {
    await authorizations.grant(toClubId(-27), toMemberId(7), new Date(0));
    await migration.moveClub(toClubId(-27), toClubId(-28));
    await migration.moveClub(toClubId(-27), toClubId(-28));
    expect(await authorizedBy(-27)).toBeNull();
    expect(await authorizedBy(-28)).toBe(7);
  });

  it("leaves the new Club unauthorized when the old one wasn't", async () => {
    await migration.moveClub(toClubId(-29), toClubId(-30));
    expect(await authorizedBy(-30)).toBeNull();
  });

  it("keeps the new Club's own authorization when both are authorized", async () => {
    await authorizations.grant(toClubId(-31), toMemberId(7), new Date(0));
    await authorizations.grant(toClubId(-32), toMemberId(8), new Date(0));
    await migration.moveClub(toClubId(-31), toClubId(-32));
    expect(await authorizedBy(-31)).toBeNull();
    expect(await authorizedBy(-32)).toBe(8);
  });

  it("keeps a single Book when the new Club already has the same link", async () => {
    await add(-25, "b1", "https://example.com/1");
    await add(-26, "b9", "https://example.com/1");
    await migration.moveClub(toClubId(-25), toClubId(-26));
    expect(await urlsOf(-25)).toEqual([]);
    expect(await urlsOf(-26)).toEqual(["https://example.com/1"]);
  });

  it("moves the Club's Readings with its Books, idempotently (002)", async () => {
    await add(-33, "b1", "https://example.com/1");
    await readings.setStatus(toClubId(-33), toMemberId(7), "b1", "reading", new Date(0));
    await migration.moveClub(toClubId(-33), toClubId(-34));
    await migration.moveClub(toClubId(-33), toClubId(-34));
    expect(await readingsOf(-33)).toEqual([]);
    expect(await readingsOf(-34)).toEqual(["7:b1:reading"]);
  });

  it("drops the Readings of a Book the new Club already had, leaving no orphans", async () => {
    await add(-35, "b1", "https://example.com/1");
    await add(-36, "b9", "https://example.com/1");
    await readings.setStatus(toClubId(-35), toMemberId(7), "b1", "reading", new Date(0));
    await readings.setStatus(toClubId(-36), toMemberId(8), "b9", "finished", new Date(0));
    await migration.moveClub(toClubId(-35), toClubId(-36));
    expect(await readingsOf(-35)).toEqual([]);
    expect(await readingsOf(-36)).toEqual(["8:b9:finished"]);
  });

  it("moves open add-book dialogs, idempotently, keeping the new Club's own (007 US-003)", async () => {
    await dialogs.open(toClubId(-37), toMemberId(7), new Date(0));
    await dialogs.open(toClubId(-37), toMemberId(8), new Date(0));
    await dialogs.open(toClubId(-38), toMemberId(8), new Date(0));
    await migration.moveClub(toClubId(-37), toClubId(-38));
    await migration.moveClub(toClubId(-37), toClubId(-38));
    expect(await dialogs.isOpen(toClubId(-37), toMemberId(7))).toBe(false);
    expect(await dialogs.isOpen(toClubId(-37), toMemberId(8))).toBe(false);
    expect(await dialogs.isOpen(toClubId(-38), toMemberId(7))).toBe(true);
    expect(await dialogs.isOpen(toClubId(-38), toMemberId(8))).toBe(true);
  });
});
