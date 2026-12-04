import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1ClubAuthorizations } from "./d1-club-authorizations.ts";

const authorizations = new D1ClubAuthorizations(env.DB);

async function rowOf(chatId: number) {
  return env.DB.prepare("SELECT chat_id, authorized_by, authorized_at FROM club_authorizations WHERE chat_id = ?")
    .bind(chatId)
    .first();
}

describe("D1ClubAuthorizations", () => {
  it("records who authorized the Club and when", async () => {
    await authorizations.grant(toClubId(-50), toMemberId(7), new Date("2026-12-04T10:00:00Z"));
    expect(await rowOf(-50)).toEqual({ chat_id: -50, authorized_by: 7, authorized_at: "2026-12-04T10:00:00.000Z" });
  });

  it("keeps the first authorization when granted again (Telegram retries)", async () => {
    await authorizations.grant(toClubId(-51), toMemberId(7), new Date("2026-12-04T10:00:00Z"));
    await authorizations.grant(toClubId(-51), toMemberId(8), new Date("2026-12-05T10:00:00Z"));
    expect(await rowOf(-51)).toMatchObject({ authorized_by: 7, authorized_at: "2026-12-04T10:00:00.000Z" });
  });

  it("revokes only the given Club", async () => {
    await authorizations.grant(toClubId(-52), toMemberId(7), new Date(0));
    await authorizations.grant(toClubId(-53), toMemberId(7), new Date(0));
    await authorizations.revoke(toClubId(-52));
    await authorizations.revoke(toClubId(-52));
    expect(await rowOf(-52)).toBeNull();
    expect(await rowOf(-53)).not.toBeNull();
  });

  it("answers whether a Club is authorized, for that Club only", async () => {
    await authorizations.grant(toClubId(-54), toMemberId(7), new Date(0));
    expect(await authorizations.isAuthorized(toClubId(-54))).toBe(true);
    expect(await authorizations.isAuthorized(toClubId(-55))).toBe(false);
    await authorizations.revoke(toClubId(-54));
    expect(await authorizations.isAuthorized(toClubId(-54))).toBe(false);
  });
});
