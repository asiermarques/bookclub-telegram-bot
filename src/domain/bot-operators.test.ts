import { describe, expect, it } from "vitest";
import { BotOperators } from "./bot-operators.ts";
import { toMemberId } from "./club.ts";

describe("BotOperators.parse", () => {
  it("reads a comma-separated list of Telegram user ids, ignoring spaces", () => {
    const operators = BotOperators.parse(" 101, 202 ,303");
    expect(operators.includes(toMemberId(101))).toBe(true);
    expect(operators.includes(toMemberId(202))).toBe(true);
    expect(operators.includes(toMemberId(303))).toBe(true);
    expect(operators.includes(toMemberId(404))).toBe(false);
  });

  it.each([undefined, "", "  ", ","])("has no Bot operators when the setting is %j (fail closed)", (raw) => {
    expect(BotOperators.parse(raw).isEmpty()).toBe(true);
  });

  it.each(["101,alice", "101,@alice", "101,-5", "101,1.5", "101,0"])(
    "has no Bot operators when any entry of %j is not a user id (fail closed)",
    (raw) => {
      const operators = BotOperators.parse(raw);
      expect(operators.isEmpty()).toBe(true);
      expect(operators.includes(toMemberId(101))).toBe(false);
    },
  );
});
