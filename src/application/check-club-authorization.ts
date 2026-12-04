import type { ClubId } from "../domain/club.ts";
import type { ClubAuthorizations } from "./ports/club-authorizations.ts";

export type CheckClubAuthorizationResult = { kind: "authorized" } | { kind: "not_authorized" };

/** Whether a group may use the bot: only Clubs a Bot operator authorized (004 FR-003, BR-003). */
export class CheckClubAuthorization {
  constructor(private readonly authorizations: ClubAuthorizations) {}

  async execute({ clubId }: { clubId: ClubId }): Promise<CheckClubAuthorizationResult> {
    return (await this.authorizations.isAuthorized(clubId)) ? { kind: "authorized" } : { kind: "not_authorized" };
  }
}
