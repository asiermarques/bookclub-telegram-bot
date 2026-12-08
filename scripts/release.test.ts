import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Api } from "grammy";
import { describe, expect, it } from "vitest";
import { release, type ReleaseDeps } from "./release.ts";
import { ALLOWED_UPDATES } from "./setup-bot.ts";

const BOT_TOKEN = "123456:SECRET-BOT-TOKEN";
const WEBHOOK_SECRET = "super-secret-webhook-value";
const WEBHOOK_URL = "https://book-club-bot.example.workers.dev/";
const SHA = "abc1234def5678abc1234def5678abc1234def56";
const VERSION = "1.2.0";

const WRANGLER_TOML = `name = "book-club-bot"
main = "src/worker.ts"

[[d1_databases]]
binding = "DB"
database_name = "book-club-bot"
database_id = "1111-2222-3333"
migrations_dir = "migrations"
`;

const RELEASE_VARS = `# production secrets
BOT_TOKEN=${BOT_TOKEN}
WEBHOOK_SECRET=${WEBHOOK_SECRET}
WEBHOOK_URL=${WEBHOOK_URL}
`;

const PENDING_MIGRATIONS = `Migrations to be applied:
┌──────────────────────────┐
│ Name                     │
├──────────────────────────┤
│ 0010_club_books.sql      │
└──────────────────────────┘
`;

interface Reply {
  code?: number;
  output?: string;
}

interface FakeOptions {
  files?: Record<string, string | undefined>;
  replies?: Record<string, Reply>;
  answer?: string;
  telegram?: Partial<Record<string, unknown | Error>>;
  postStatus?: number;
}

interface Call {
  command: string;
  input?: string;
}

const DEFAULT_REPLIES: Record<string, Reply> = {
  "git rev-parse --abbrev-ref HEAD": { output: "main\n" },
  "git rev-parse HEAD": { output: `${SHA}\n` },
  "git rev-parse origin/main": { output: `${SHA}\n` },
  [`git log -1 --format=%h %s ${SHA}`]: { output: "abc1234 recommendations\n" },
  "npx wrangler d1 migrations list DB --remote": { output: PENDING_MIGRATIONS },
};

const DEFAULT_TELEGRAM: Record<string, unknown> = {
  setWebhook: true,
  setMyCommands: true,
  getMe: { id: 1, is_bot: true, first_name: "Book Club", username: "club_bot" },
  getWebhookInfo: { url: WEBHOOK_URL, has_custom_certificate: false, pending_update_count: 0, allowed_updates: [...ALLOWED_UPDATES] },
};

async function runRelease(args: string[], options: FakeOptions = {}) {
  const files: Record<string, string | undefined> = { "wrangler.toml": WRANGLER_TOML, ".release.vars": RELEASE_VARS, ...options.files };
  const replies = { ...DEFAULT_REPLIES, ...options.replies };
  const telegramReplies = { ...DEFAULT_TELEGRAM, ...options.telegram };
  const calls: Call[] = [];
  const lines: string[] = [];
  const questions: string[] = [];
  const posts: string[] = [];
  const tokens: string[] = [];

  const deps: ReleaseDeps = {
    run: async (command, commandArgs, runOptions) => {
      const key = [command, ...commandArgs].join(" ");
      calls.push(runOptions?.input === undefined ? { command: key } : { command: key, input: runOptions.input });
      const reply = replies[key] ?? {};
      return { code: reply.code ?? 0, output: reply.output ?? "" };
    },
    readFile: (path) => files[path],
    ask: async (question) => {
      questions.push(question);
      return options.answer ?? "yes";
    },
    telegram: (token) => {
      tokens.push(token);
      const api = new Api(token);
      api.config.use(async (_prev, method) => {
        calls.push({ command: `telegram ${method}` });
        const reply = telegramReplies[method];
        if (reply instanceof Error) throw reply;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return { ok: true, result: reply } as any;
      });
      return api;
    },
    postStatus: async (url) => {
      posts.push(url);
      calls.push({ command: `POST ${url}` });
      return options.postStatus ?? 401;
    },
    log: (line) => lines.push(line),
  };

  const exitCode = await release(args, deps);
  const output = lines.join("\n");
  // Acceptance criterion 7 of the requisites: no run, successful or not, prints a secret.
  expect(output).not.toContain(BOT_TOKEN);
  expect(output).not.toContain(WEBHOOK_SECRET);
  const commands = calls.map((call) => call.command);
  return { exitCode, output, calls, commands, questions, posts, tokens };
}

const PRODUCTION_COMMANDS = [
  "npm run check",
  "npx wrangler d1 migrations apply DB --remote --force",
  "npx wrangler deploy",
  "npx wrangler secret put BOT_INFO",
  `git tag -a v${VERSION} ${SHA} -m Release v${VERSION}`,
  `git push origin refs/tags/v${VERSION}`,
  `gh release create v${VERSION} --verify-tag --generate-notes --title v${VERSION}`,
];

function expectNoProductionChange(result: Awaited<ReturnType<typeof runRelease>>) {
  for (const command of PRODUCTION_COMMANDS) expect(result.commands).not.toContain(command);
  expect(result.commands.filter((command) => command.startsWith("telegram "))).toEqual([]);
  expect(result.posts).toEqual([]);
  expect(result.exitCode).not.toBe(0);
}

describe("release: version argument (US-004)", () => {
  it.each([[[]], [["latest"]], [["v1.2.0"]], [["1.2"]]])("refuses %j before anything else, explaining the format", async (args) => {
    const result = await runRelease(args);
    expectNoProductionChange(result);
    expect(result.output).toContain("MAJOR.MINOR.PATCH");
    expect(result.questions).toEqual([]);
  });

  it("refuses a version whose tag already exists on origin", async () => {
    const result = await runRelease([VERSION], {
      replies: { [`git ls-remote --tags origin refs/tags/v${VERSION}`]: { output: `${SHA}\trefs/tags/v${VERSION}\n` } },
    });
    expectNoProductionChange(result);
    expect(result.output).toContain(`v${VERSION} already exists`);
    expect(result.questions).toEqual([]);
  });

  it("refuses a version whose tag already exists locally", async () => {
    const result = await runRelease([VERSION], { replies: { [`git tag --list v${VERSION}`]: { output: `v${VERSION}\n` } } });
    expectNoProductionChange(result);
    expect(result.output).toContain(`v${VERSION} already exists`);
  });

  it("refuses when gh is not authenticated, since the release could not be recorded", async () => {
    const result = await runRelease([VERSION], { replies: { "gh auth status": { code: 1 } } });
    expectNoProductionChange(result);
    expect(result.output).toContain("gh auth login");
  });
});

describe("release: git guards (US-001)", () => {
  it("refuses uncommitted changes before showing the plan", async () => {
    const result = await runRelease([VERSION], { replies: { "git status --porcelain": { output: " M src/worker.ts\n" } } });
    expectNoProductionChange(result);
    expect(result.output).toContain("uncommitted changes");
    expect(result.questions).toEqual([]);
  });

  it("refuses another branch", async () => {
    const result = await runRelease([VERSION], { replies: { "git rev-parse --abbrev-ref HEAD": { output: "feature\n" } } });
    expectNoProductionChange(result);
    expect(result.output).toContain("main");
    expect(result.output).toContain("feature");
  });

  it("refuses a main that differs from origin/main", async () => {
    const result = await runRelease([VERSION], { replies: { "git rev-parse origin/main": { output: "0000000000\n" } } });
    expect(result.commands).toContain("git fetch origin main");
    expectNoProductionChange(result);
    expect(result.output).toContain("origin/main");
  });
});

describe("release: wrangler.toml guard (US-001)", () => {
  it("refuses without wrangler.toml and points to docs/SETUP.md step 3", async () => {
    const result = await runRelease([VERSION], { files: { "wrangler.toml": undefined } });
    expectNoProductionChange(result);
    expect(result.output).toContain("docs/SETUP.md");
    expect(result.output).toContain("step 3");
  });

  it("refuses a DB binding without database_id", async () => {
    const toml = WRANGLER_TOML.replace(/database_id = .*/, '# database_id = "<printed by wrangler>"');
    const result = await runRelease([VERSION], { files: { "wrangler.toml": toml } });
    expectNoProductionChange(result);
    expect(result.output).toContain("database_id");
  });

  it("refuses a database_id that belongs to another binding", async () => {
    const toml = WRANGLER_TOML.replace('binding = "DB"', 'binding = "OTHER"');
    const result = await runRelease([VERSION], { files: { "wrangler.toml": toml } });
    expectNoProductionChange(result);
    expect(result.output).toContain("DB");
  });
});

describe("release: local secrets file (US-002)", () => {
  it("refuses a missing .release.vars", async () => {
    const result = await runRelease([VERSION], { files: { ".release.vars": undefined } });
    expectNoProductionChange(result);
    expect(result.output).toContain(".release.vars");
  });

  it("names the missing value without printing any secret", async () => {
    const vars = RELEASE_VARS.replace(/WEBHOOK_SECRET=.*\n/, "");
    const result = await runRelease([VERSION], { files: { ".release.vars": vars } });
    expectNoProductionChange(result);
    expect(result.output).toContain("WEBHOOK_SECRET");
    expect(result.questions).toEqual([]);
  });

  it("treats an empty value as missing", async () => {
    const vars = RELEASE_VARS.replace(/BOT_TOKEN=.*\n/, "BOT_TOKEN=\n");
    const result = await runRelease([VERSION], { files: { ".release.vars": vars } });
    expectNoProductionChange(result);
    expect(result.output).toContain("BOT_TOKEN");
  });

  it("requires an https:// WEBHOOK_URL", async () => {
    const vars = RELEASE_VARS.replace(WEBHOOK_URL, "http://book-club-bot.example.workers.dev/");
    const result = await runRelease([VERSION], { files: { ".release.vars": vars } });
    expectNoProductionChange(result);
    expect(result.output).toContain("https://");
  });
});

describe("release: plan and confirmation (US-001)", () => {
  it("shows the plan and changes nothing when the maintainer declines", async () => {
    const result = await runRelease([VERSION], { answer: "no" });
    expect(result.questions).toHaveLength(1);
    expect(result.output).toContain("abc1234 recommendations");
    expect(result.output).toContain(`v${VERSION}`);
    expect(result.output).toContain("0010_club_books.sql");
    expect(result.output).toContain(WEBHOOK_URL);
    expect(result.output).toMatch(/cancelled/i);
    expectNoProductionChange(result);
  });

  it("says when no migration is pending", async () => {
    const result = await runRelease([VERSION], {
      answer: "",
      replies: { "npx wrangler d1 migrations list DB --remote": { output: "✅ No migrations to apply!\n" } },
    });
    expect(result.output).toMatch(/pending migrations: none/i);
    expectNoProductionChange(result);
  });

  it("refuses when the remote migrations can't be listed", async () => {
    const result = await runRelease([VERSION], { replies: { "npx wrangler d1 migrations list DB --remote": { code: 1, output: "Not logged in" } } });
    expectNoProductionChange(result);
    expect(result.output).toContain("wrangler whoami");
    expect(result.questions).toEqual([]);
  });
});

describe("release: happy path (US-001 – US-004)", () => {
  it("runs every step in order and records the release on the commit shown in the plan", async () => {
    const result = await runRelease([VERSION]);
    expect(result.exitCode).toBe(0);
    const production = result.commands.filter((command) => PRODUCTION_COMMANDS.includes(command) || command.startsWith("telegram ") || command.startsWith("POST "));
    expect(production).toEqual([
      "npm run check",
      "npx wrangler d1 migrations apply DB --remote --force",
      "npx wrangler deploy",
      "telegram setWebhook",
      "telegram setMyCommands",
      "telegram getMe",
      "npx wrangler secret put BOT_INFO",
      `POST ${WEBHOOK_URL}`,
      "telegram getWebhookInfo",
      `git tag -a v${VERSION} ${SHA} -m Release v${VERSION}`,
      `git push origin refs/tags/v${VERSION}`,
      `gh release create v${VERSION} --verify-tag --generate-notes --title v${VERSION}`,
    ]);
    expect(result.tokens.every((token) => token === BOT_TOKEN)).toBe(true);
    expect(result.output).toMatch(/released v1\.2\.0/i);
    expect(result.output).toContain("docs/SETUP.md");
  });

  it("feeds the getMe JSON to `wrangler secret put BOT_INFO` on stdin, never as an argument", async () => {
    const result = await runRelease([VERSION]);
    const secretPut = result.calls.find((call) => call.command === "npx wrangler secret put BOT_INFO");
    expect(JSON.parse(secretPut?.input ?? "")).toMatchObject({ username: "club_bot" });
    expect(result.commands.some((command) => command.includes("club_bot"))).toBe(false);
  });

  it("reports each verification check as passed", async () => {
    const result = await runRelease([VERSION]);
    expect(result.output).toMatch(/401/);
    expect(result.output).toMatch(/webhook url/i);
    expect(result.output).toMatch(/allowed_updates/);
    expect(result.output).toMatch(/no delivery error/i);
  });
});

describe("release: stop and report (US-001 – US-004)", () => {
  it("stops after a failing check, before any production step", async () => {
    const result = await runRelease([VERSION], { replies: { "npm run check": { code: 1 } } });
    expect(result.commands).toContain("npm run check");
    expectNoProductionChange({ ...result, commands: result.commands.filter((command) => command !== "npm run check") });
    expect(result.output).toMatch(/failed: check/i);
    expect(result.output).toMatch(/no production step ran/i);
  });

  it("does not deploy when migrations fail", async () => {
    const result = await runRelease([VERSION], { replies: { "npx wrangler d1 migrations apply DB --remote --force": { code: 1 } } });
    expect(result.commands).not.toContain("npx wrangler deploy");
    expect(result.output).toMatch(/failed: migrate/i);
    expect(result.output).toMatch(/not deployed/i);
    expect(result.exitCode).not.toBe(0);
  });

  it("reports completed steps when bot setup fails, without leaking the token or the webhook secret", async () => {
    const result = await runRelease([VERSION], {
      telegram: { setWebhook: new Error(`request to https://api.telegram.org/bot${BOT_TOKEN}/setWebhook failed (secret ${WEBHOOK_SECRET})`) },
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toMatch(/completed: check, migrate, deploy/i);
    expect(result.output).toMatch(/failed: bot setup/i);
    expect(result.output).toContain("setWebhook failed");
    expect(result.commands).not.toContain("npx wrangler secret put BOT_INFO");
    expect(result.commands.some((command) => command.startsWith("git tag -a"))).toBe(false);
  });

  it("stops when the Worker doesn't reject unauthenticated calls, reporting the status it got", async () => {
    const result = await runRelease([VERSION], { postStatus: 200 });
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toMatch(/failed: verify/i);
    expect(result.output).toContain("200");
    expect(result.output).toContain("npx wrangler rollback");
    expect(result.commands.some((command) => command.startsWith("git tag -a") || command.startsWith("gh release"))).toBe(false);
  });

  it("stops when the webhook reports a delivery error, with its message and the rollback hint", async () => {
    const result = await runRelease([VERSION], {
      telegram: { getWebhookInfo: { ...(DEFAULT_TELEGRAM.getWebhookInfo as object), last_error_date: 1, last_error_message: "Wrong response from the webhook: 500 Internal Server Error" } },
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain("Wrong response from the webhook: 500 Internal Server Error");
    expect(result.output).toMatch(/new version is live/i);
    expect(result.output).toContain("npx wrangler rollback");
    expect(result.output).toMatch(/doesn't undo migrations/i);
    expect(result.commands.some((command) => command.startsWith("git tag -a") || command.startsWith("gh release"))).toBe(false);
  });

  it("fails verification when the webhook points elsewhere or lists other update types", async () => {
    const elsewhere = await runRelease([VERSION], { telegram: { getWebhookInfo: { ...(DEFAULT_TELEGRAM.getWebhookInfo as object), url: "https://other.example/" } } });
    expect(elsewhere.exitCode).not.toBe(0);
    expect(elsewhere.output).toContain("https://other.example/");

    const updates = await runRelease([VERSION], { telegram: { getWebhookInfo: { ...(DEFAULT_TELEGRAM.getWebhookInfo as object), allowed_updates: ["message"] } } });
    expect(updates.exitCode).not.toBe(0);
    expect(updates.output).toMatch(/allowed_updates/);
    expect(updates.commands.some((command) => command.startsWith("git tag -a"))).toBe(false);
  });

  it("prints the exact command to finish by hand when the GitHub release fails after the tag was pushed", async () => {
    const result = await runRelease([VERSION], {
      replies: { [`gh release create v${VERSION} --verify-tag --generate-notes --title v${VERSION}`]: { code: 1 } },
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toMatch(/deployed and tagged/i);
    expect(result.output).toContain(`gh release create v${VERSION} --verify-tag --generate-notes --title v${VERSION}`);
  });
});

describe("release: local secrets file is never committed (US-002)", () => {
  it("git-ignores .release.vars and ships an example without values", () => {
    expect(() => execFileSync("git", ["check-ignore", "--quiet", ".release.vars"])).not.toThrow();
    expect(() => execFileSync("git", ["check-ignore", "--quiet", ".release.vars.example"])).toThrow();
    const example = readFileSync(".release.vars.example", "utf8");
    const assignments = example.split("\n").filter((line) => /^[A-Z_]+=/.test(line));
    expect(assignments).toEqual(["BOT_TOKEN=", "WEBHOOK_SECRET=", "WEBHOOK_URL="]);
  });
});
