import { describe, expect, it } from "vitest";
import type { ClubMigration } from "./ports/club-migration.ts";
import { toClubId } from "../domain/club.ts";
import { MigrateClub } from "./migrate-club.ts";

function recordingMigration() {
  const moves: [number, number][] = [];
  const port: ClubMigration = { moveClub: async (from, to) => void moves.push([from, to]) };
  return { port, moves };
}

describe("MigrateClub", () => {
  it("moves the Club's data from the old chat id to the new one", async () => {
    const { port, moves } = recordingMigration();
    await new MigrateClub(port).execute({ from: toClubId(-1), to: toClubId(-100) });
    expect(moves).toEqual([[-1, -100]]);
  });

  it("does nothing when both ids are the same", async () => {
    const { port, moves } = recordingMigration();
    await new MigrateClub(port).execute({ from: toClubId(-1), to: toClubId(-1) });
    expect(moves).toEqual([]);
  });
});
