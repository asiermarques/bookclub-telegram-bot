import type { BotOperators } from "../domain/bot-operators.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { ClubAuthorizations } from "./ports/club-authorizations.ts";
import type { Clock } from "./ports/system.ts";

export type AuthorizeClubResult = { kind: "authorized" } | { kind: "not_operator" };

/** The bot was added to a group: only a Bot operator's addition authorizes it (004 FR-001, FR-002). */
export class AuthorizeClub {
  constructor(
    private readonly authorizations: ClubAuthorizations,
    private readonly operators: BotOperators,
    private readonly clock: Clock,
  ) {}

  async execute({ clubId, addedBy }: { clubId: ClubId; addedBy: MemberId }): Promise<AuthorizeClubResult> {
    if (!this.operators.includes(addedBy)) return { kind: "not_operator" };
    await this.authorizations.grant(clubId, addedBy, this.clock.now());
    return { kind: "authorized" };
  }
}
