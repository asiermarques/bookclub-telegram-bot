import type { ClubId } from "../../domain/club.ts";

/**
 * Moves everything a Club owns from one chat id to another (group → supergroup upgrade).
 * Must be idempotent. Every new Club-owned table must be included (ADR 0004).
 */
export interface ClubMigration {
  moveClub(from: ClubId, to: ClubId): Promise<void>;
}
