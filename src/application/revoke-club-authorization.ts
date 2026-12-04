import type { ClubId } from "../domain/club.ts";
import type { ClubAuthorizations } from "./ports/club-authorizations.ts";

/** The bot left or was removed from a group: adding it again needs a Bot operator (004 FR-004). */
export class RevokeClubAuthorization {
  constructor(private readonly authorizations: ClubAuthorizations) {}

  async execute({ clubId }: { clubId: ClubId }): Promise<void> {
    await this.authorizations.revoke(clubId);
  }
}
