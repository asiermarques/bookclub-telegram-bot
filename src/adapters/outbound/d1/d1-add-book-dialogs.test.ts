import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toClubId, toMemberId } from "../../../domain/club.ts";
import { D1AddBookDialogs } from "./d1-add-book-dialogs.ts";

const dialogs = new D1AddBookDialogs(env.DB);

async function rowsOf(chatId: number) {
  const { results } = await env.DB.prepare("SELECT chat_id, user_id, opened_at FROM add_book_dialogs WHERE chat_id = ? ORDER BY user_id")
    .bind(chatId)
    .all();
  return results;
}

describe("D1AddBookDialogs (007 US-003)", () => {
  it("opens one dialog per Member and Club, replacing an open one", async () => {
    await dialogs.open(toClubId(-60), toMemberId(7), new Date("2026-12-07T10:00:00Z"));
    await dialogs.open(toClubId(-60), toMemberId(7), new Date("2026-12-07T11:00:00Z"));
    expect(await rowsOf(-60)).toEqual([{ chat_id: -60, user_id: 7, opened_at: "2026-12-07T11:00:00.000Z" }]);
  });

  it("answers whether a Member has an open dialog, in that Club only", async () => {
    await dialogs.open(toClubId(-61), toMemberId(7), new Date(0));
    expect(await dialogs.isOpen(toClubId(-61), toMemberId(7))).toBe(true);
    expect(await dialogs.isOpen(toClubId(-61), toMemberId(8))).toBe(false);
    expect(await dialogs.isOpen(toClubId(-62), toMemberId(7))).toBe(false);
  });

  it("closes only the Member's dialog in that Club, idempotently", async () => {
    await dialogs.open(toClubId(-63), toMemberId(7), new Date(0));
    await dialogs.open(toClubId(-63), toMemberId(8), new Date(0));
    await dialogs.open(toClubId(-64), toMemberId(7), new Date(0));
    await dialogs.close(toClubId(-63), toMemberId(7));
    await dialogs.close(toClubId(-63), toMemberId(7));
    expect(await dialogs.isOpen(toClubId(-63), toMemberId(7))).toBe(false);
    expect(await dialogs.isOpen(toClubId(-63), toMemberId(8))).toBe(true);
    expect(await dialogs.isOpen(toClubId(-64), toMemberId(7))).toBe(true);
  });
});
