import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { toMemberId } from "../../../domain/club.ts";
import { D1MemberDirectory } from "./d1-member-directory.ts";

describe("D1MemberDirectory.record", () => {
  it("inserts and then updates a Member's display name", async () => {
    const directory = new D1MemberDirectory(env.DB);
    await directory.record({ id: toMemberId(7), displayName: "Alice" }, new Date("2026-12-01T00:00:00Z"));
    await directory.record({ id: toMemberId(7), displayName: "Alice B." }, new Date("2026-12-02T00:00:00Z"));

    const row = await env.DB.prepare("SELECT display_name, updated_at FROM members WHERE user_id = ?").bind(7).first();
    expect(row).toEqual({ display_name: "Alice B.", updated_at: "2026-12-02T00:00:00.000Z" });
  });
});
