import { beforeEach, describe, expect, it } from "vitest";
import { fixedClock, InMemoryClubAuthorizations } from "../../test/support/in-memory.ts";
import { BotOperators } from "../domain/bot-operators.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { AuthorizeClub } from "./authorize-club.ts";
import { CheckClubAuthorization } from "./check-club-authorization.ts";
import { RevokeClubAuthorization } from "./revoke-club-authorization.ts";

const club = toClubId(-1);
const ana = toMemberId(1);
const luis = toMemberId(2);

describe("Club authorization (004 US-001)", () => {
  let authorizations: InMemoryClubAuthorizations;

  beforeEach(() => {
    authorizations = new InMemoryClubAuthorizations();
  });

  const authorize = (operators: string | undefined, addedBy = ana) =>
    new AuthorizeClub(authorizations, BotOperators.parse(operators), fixedClock("2026-12-04T10:00:00Z")).execute({ clubId: club, addedBy });

  it("authorizes the Club when a Bot operator adds the bot", async () => {
    expect(await authorize("1,3")).toEqual({ kind: "authorized" });
    expect(authorizations.byClub.get(club)).toEqual({ by: ana, at: new Date("2026-12-04T10:00:00Z") });
  });

  it("does not authorize the Club when the adder is not a Bot operator", async () => {
    expect(await authorize("1", luis)).toEqual({ kind: "not_operator" });
    expect(authorizations.byClub.has(club)).toBe(false);
  });

  it("does not authorize any Club when no Bot operators are configured", async () => {
    expect(await authorize(undefined)).toEqual({ kind: "not_operator" });
    expect(authorizations.byClub.has(club)).toBe(false);
  });

  it("is idempotent when the same addition is processed twice", async () => {
    await authorize("1");
    expect(await authorize("1")).toEqual({ kind: "authorized" });
    expect(authorizations.byClub.size).toBe(1);
  });

  it("revokes the authorization when the bot is removed", async () => {
    await authorize("1");
    await new RevokeClubAuthorization(authorizations).execute({ clubId: club });
    expect(authorizations.byClub.has(club)).toBe(false);
  });

  it("revoking a Club that isn't authorized does nothing", async () => {
    await new RevokeClubAuthorization(authorizations).execute({ clubId: club });
    expect(authorizations.byClub.size).toBe(0);
  });
});

describe("Checking a Club's authorization (004 US-003)", () => {
  let authorizations: InMemoryClubAuthorizations;

  beforeEach(() => {
    authorizations = new InMemoryClubAuthorizations();
  });

  const check = () => new CheckClubAuthorization(authorizations).execute({ clubId: club });

  it("says an authorized Club is authorized", async () => {
    await authorizations.grant(club, ana, new Date(0));
    expect(await check()).toEqual({ kind: "authorized" });
  });

  it("says a group nobody authorized is not authorized", async () => {
    await authorizations.grant(toClubId(-2), ana, new Date(0));
    expect(await check()).toEqual({ kind: "not_authorized" });
  });

  it("says a Club is no longer authorized once the bot was removed", async () => {
    await authorizations.grant(club, ana, new Date(0));
    await new RevokeClubAuthorization(authorizations).execute({ clubId: club });
    expect(await check()).toEqual({ kind: "not_authorized" });
  });
});
