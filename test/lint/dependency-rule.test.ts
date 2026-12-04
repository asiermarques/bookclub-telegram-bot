import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIdsFor(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? message.message);
}

describe("hexagonal dependency rule (ADR 0002)", () => {
  it.each([
    ["src/domain/x.ts", 'import { Bot } from "grammy";\nexport const x = Bot;\n'],
    ["src/application/x.ts", 'import type { Context } from "grammy";\nexport type X = Context;\n'],
    ["src/domain/x.ts", 'import { env } from "cloudflare:workers";\nexport const x = env;\n'],
    ["src/application/x.ts", 'import type { D1Database } from "@cloudflare/workers-types";\nexport type X = D1Database;\n'],
  ])("fails lint for %s importing infrastructure", async (filePath, code) => {
    expect(await ruleIdsFor(filePath, code)).toContain("no-restricted-imports");
  });

  it.each(["src/domain/x.ts", "src/application/x.ts"])("fails lint for %s calling fetch", async (filePath) => {
    expect(await ruleIdsFor(filePath, 'export const load = () => fetch("https://example.com");\n')).toContain(
      "no-restricted-globals",
    );
  });

  it("allows adapters to import grammy and call fetch", async () => {
    const code = 'import { Bot } from "grammy";\nexport const x = Bot;\nexport const load = () => fetch("https://example.com");\n';
    expect(await ruleIdsFor("src/adapters/inbound/telegram/x.ts", code)).toEqual([]);
  });
});
