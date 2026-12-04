import type { ClubId } from "../domain/club.ts";
import type { ClubMigration } from "./ports/club-migration.ts";

/** Keeps a Club's data when Telegram upgrades its group to a supergroup (FR-010). */
export class MigrateClub {
  constructor(private readonly migration: ClubMigration) {}

  async execute({ from, to }: { from: ClubId; to: ClubId }): Promise<void> {
    if (from === to) return;
    await this.migration.moveClub(from, to);
  }
}
