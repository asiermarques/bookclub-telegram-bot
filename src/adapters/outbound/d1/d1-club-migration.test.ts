import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1BookRepository } from "./d1-book-repository.ts";
import { D1ClubMigration } from "./d1-club-migration.ts";

const books = new D1BookRepository(env.DB);
const migration = new D1ClubMigration(env.DB);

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

  it("keeps a single Book when the new Club already has the same link", async () => {
    await add(-25, "b1", "https://example.com/1");
    await add(-26, "b9", "https://example.com/1");
    await migration.moveClub(toClubId(-25), toClubId(-26));
    expect(await urlsOf(-25)).toEqual([]);
    expect(await urlsOf(-26)).toEqual(["https://example.com/1"]);
  });
});
