import { type MemberId, toMemberId } from "./club.ts";

const USER_ID = /^[1-9]\d*$/;

/**
 * The Telegram users who authorize Clubs by adding the bot to a group (requisites 004).
 * Identified by user id, never by username, which can change (BR-001).
 */
export class BotOperators {
  private constructor(private readonly ids: ReadonlySet<MemberId>) {}

  /**
   * Parses the deployment setting: comma-separated user ids. A missing or malformed setting
   * yields no Bot operators, so no group can be authorized (fail closed, BR-002).
   */
  static parse(raw: string | undefined): BotOperators {
    const entries = (raw ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry !== "");
    if (!entries.every((entry) => USER_ID.test(entry))) return new BotOperators(new Set());
    return new BotOperators(new Set(entries.map((entry) => toMemberId(Number(entry)))));
  }

  includes(userId: MemberId): boolean {
    return this.ids.has(userId);
  }

  isEmpty(): boolean {
    return this.ids.size === 0;
  }
}
