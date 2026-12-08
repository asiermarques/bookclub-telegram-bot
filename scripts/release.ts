/**
 * Production release: takes a clean, synced `main` to production after one confirmation.
 *
 * Preflight (read-only): version argument, wrangler.toml, .release.vars, git state, tag, gh auth,
 * pending remote migrations. Then, in order: check → migrate → deploy → bot setup →
 * store BOT_INFO → verify → tag → GitHub release. Stops at the first failing step.
 *
 * Usage:
 *   npm run release <MAJOR.MINOR.PATCH>
 *
 * Secrets (BOT_TOKEN, WEBHOOK_SECRET) and WEBHOOK_URL come from the git-ignored `.release.vars`;
 * see `.release.vars.example` and docs/SETUP.md, "Releasing a new version".
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Api } from "grammy";
import { ALLOWED_UPDATES, setupBot } from "./setup-bot.ts";

export interface CommandResult {
  code: number;
  output: string;
}

/** Runs a command without a shell. `capture` returns its output instead of streaming it. */
export type RunCommand = (command: string, args: readonly string[], options?: { input?: string; capture?: boolean }) => Promise<CommandResult>;

export interface ReleaseDeps {
  run: RunCommand;
  readFile: (path: string) => string | undefined;
  ask: (question: string) => Promise<string>;
  telegram: (token: string) => Api;
  /** Sends an unauthenticated POST and returns the HTTP status. */
  postStatus: (url: string) => Promise<number>;
  log: (line: string) => void;
}

const SECRETS_FILE = ".release.vars";
const REQUIRED_VARS = ["BOT_TOKEN", "WEBHOOK_SECRET", "WEBHOOK_URL"] as const;
type ReleaseVars = Record<(typeof REQUIRED_VARS)[number], string>;

const RELEASE_GUIDE = 'docs/SETUP.md, "Releasing a new version"';
const ROLLBACK_HINT = "To go back, `npx wrangler rollback` returns to the previous Worker version (it doesn't undo migrations).";

class Refusal extends Error {}

interface Release {
  version: string;
  tag: string;
  sha: string;
  commit: string;
  vars: ReleaseVars;
  pendingMigrations: string[];
}

interface Step {
  name: string;
  run: () => Promise<void>;
  /** What the maintainer can do when this step fails. */
  onFailure: string;
}

export async function release(args: readonly string[], deps: ReleaseDeps): Promise<number> {
  const secrets: string[] = [];
  const say = (line: string) => deps.log(secrets.reduce((text, secret) => text.split(secret).join("***"), line));

  let plan: Release;
  try {
    plan = await preflight(args, deps, (vars) => secrets.push(vars.BOT_TOKEN, vars.WEBHOOK_SECRET));
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    say(`Release refused: ${error.message}`);
    say("Nothing was changed.");
    return 1;
  }

  showPlan(plan, say);
  const answer = await deps.ask(`Release ${plan.tag} to production? Type "yes" to continue: `);
  if (answer.trim().toLowerCase() !== "yes") {
    say("Release cancelled. Nothing was changed.");
    return 1;
  }

  const completed: string[] = [];
  for (const step of releaseSteps(plan, deps, say)) {
    say(`\n▶ ${step.name}`);
    try {
      await step.run();
    } catch (error) {
      say(`\n✗ Release ${plan.tag} stopped.`);
      say(`  Completed: ${completed.length > 0 ? completed.join(", ") : "nothing"}`);
      say(`  Failed: ${step.name} — ${error instanceof Error ? error.message : String(error)}`);
      say(`  ${step.onFailure}`);
      return 1;
    }
    completed.push(step.name);
    say(`✓ ${step.name}`);
  }

  say(`\n✓ Released ${plan.tag} (${plan.commit}).`);
  say(`  Some versions need manual upgrade steps: check the upgrade notes in ${RELEASE_GUIDE}.`);
  return 0;
}

async function preflight(args: readonly string[], deps: ReleaseDeps, onSecrets: (vars: ReleaseVars) => void): Promise<Release> {
  const version = args[0] ?? "";
  if (args.length !== 1 || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Refusal("pass the version as MAJOR.MINOR.PATCH, for example `npm run release 1.2.0`.");
  }
  const tag = `v${version}`;

  const toml = deps.readFile("wrangler.toml");
  if (toml === undefined) throw new Refusal("wrangler.toml is missing. Create it as in docs/SETUP.md step 3.");
  if (!hasDeployableDatabase(toml)) {
    throw new Refusal('wrangler.toml has no [[d1_databases]] block with binding "DB" and a database_id. Fix it as in docs/SETUP.md step 3.');
  }

  const vars = readReleaseVars(deps.readFile(SECRETS_FILE));
  onSecrets(vars);

  const git = (...gitArgs: string[]) => capture(deps, "git", gitArgs);
  const branch = (await git("rev-parse", "--abbrev-ref", "HEAD")).trim();
  if (branch !== "main") throw new Refusal(`releases are made from main, but the checkout is on ${branch}.`);
  if ((await git("status", "--porcelain")).trim() !== "") throw new Refusal("the checkout has uncommitted changes.");
  await git("fetch", "origin", "main");
  const sha = (await git("rev-parse", "HEAD")).trim();
  if ((await git("rev-parse", "origin/main")).trim() !== sha) throw new Refusal("main is not in sync with origin/main. Pull or push first.");

  const localTag = await git("tag", "--list", tag);
  const remoteTag = await git("ls-remote", "--tags", "origin", `refs/tags/${tag}`);
  if (localTag.trim() !== "" || remoteTag.trim() !== "") throw new Refusal(`tag ${tag} already exists. Pick a new version.`);

  if ((await deps.run("gh", ["auth", "status"], { capture: true })).code !== 0) {
    throw new Refusal("the GitHub CLI is not authenticated, so the release could not be recorded. Run `gh auth login`.");
  }

  const commit = (await git("log", "-1", "--format=%h %s", sha)).trim();

  const migrations = await deps.run("npx", ["wrangler", "d1", "migrations", "list", "DB", "--remote"], { capture: true });
  if (migrations.code !== 0) {
    throw new Refusal(`couldn't list the remote D1 migrations. Check Wrangler is logged in to the right account (\`npx wrangler whoami\`).\n${migrations.output.trim()}`);
  }
  const pendingMigrations = [...new Set(migrations.output.match(/\b\d+_[\w.-]+\.sql\b/g) ?? [])];

  return { version, tag, sha, commit, vars, pendingMigrations };
}

async function capture(deps: ReleaseDeps, command: string, args: string[]): Promise<string> {
  const result = await deps.run(command, args, { capture: true });
  if (result.code !== 0) throw new Refusal(`\`${[command, ...args].join(" ")}\` failed.\n${result.output.trim()}`);
  return result.output;
}

function hasDeployableDatabase(toml: string): boolean {
  return toml
    .split(/^\s*\[/m)
    .filter((table) => table.startsWith("[d1_databases]]"))
    .some((table) => /^\s*binding\s*=\s*"DB"/m.test(table) && /^\s*database_id\s*=\s*"[^"]+"/m.test(table));
}

function readReleaseVars(content: string | undefined): ReleaseVars {
  if (content === undefined) throw new Refusal(`${SECRETS_FILE} is missing. Copy .release.vars.example to ${SECRETS_FILE} and fill it in.`);
  const values = new Map<string, string>();
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    const separator = trimmed.indexOf("=");
    if (trimmed === "" || trimmed.startsWith("#") || separator < 0) continue;
    values.set(trimmed.slice(0, separator).trim(), trimmed.slice(separator + 1).trim().replace(/^(["'])(.*)\1$/, "$2"));
  }
  const missing = REQUIRED_VARS.filter((key) => !values.get(key));
  if (missing.length > 0) throw new Refusal(`${SECRETS_FILE} has no value for ${missing.join(", ")}.`);
  const vars = Object.fromEntries(REQUIRED_VARS.map((key) => [key, values.get(key) as string])) as ReleaseVars;
  if (!vars.WEBHOOK_URL.startsWith("https://")) throw new Refusal(`WEBHOOK_URL in ${SECRETS_FILE} must start with https://.`);
  return vars;
}

function showPlan(plan: Release, say: (line: string) => void): void {
  say(`Release plan for ${plan.tag}`);
  say(`  Commit:             ${plan.commit}`);
  say(`  Tag:                ${plan.tag}`);
  say(`  Worker URL:         ${plan.vars.WEBHOOK_URL}`);
  say(`  Pending migrations: ${plan.pendingMigrations.length > 0 ? plan.pendingMigrations.join(", ") : "none"}`);
  say("  Steps:              check → migrate → deploy → bot setup → store BOT_INFO → verify → tag → GitHub release");
  say(`  Manual upgrade steps some versions need are not run: read the upgrade notes in ${RELEASE_GUIDE} first.`);
}

function releaseSteps(plan: Release, deps: ReleaseDeps, say: (line: string) => void): Step[] {
  const { tag, sha, vars } = plan;
  const api = deps.telegram(vars.BOT_TOKEN);
  let botInfo = "";

  const exec = async (command: string, args: string[], input?: string) => {
    const result = await deps.run(command, args, input === undefined ? {} : { input });
    if (result.code !== 0) throw new Error(`\`${[command, ...args].join(" ")}\` exited with code ${result.code}`);
  };
  const releaseCommand = ["gh", "release", "create", tag, "--verify-tag", "--generate-notes", "--title", tag];
  const live = `The new version is live. Fix the cause and run the release again with the same version, or finish by hand with ${RELEASE_GUIDE}. ${ROLLBACK_HINT}`;

  return [
    {
      name: "check",
      run: () => exec("npm", ["run", "check"]),
      onFailure: "No production step ran. Fix the checks and run the release again.",
    },
    {
      name: "migrate",
      run: () => exec("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--remote", "--force"]),
      onFailure: `The Worker was not deployed. Migrations applied before the failing one stay applied. Fix the cause and run the release again (see ${RELEASE_GUIDE}).`,
    },
    {
      name: "deploy",
      run: () => exec("npx", ["wrangler", "deploy"]),
      onFailure: `Migrations are applied; the previous Worker version is probably still live. Run the release again or finish by hand with ${RELEASE_GUIDE}.`,
    },
    {
      name: "bot setup",
      run: async () => {
        botInfo = await setupBot(api, { webhookUrl: vars.WEBHOOK_URL, webhookSecret: vars.WEBHOOK_SECRET });
      },
      onFailure: live,
    },
    {
      name: "store BOT_INFO",
      run: () => exec("npx", ["wrangler", "secret", "put", "BOT_INFO"], botInfo),
      onFailure: live,
    },
    {
      name: "verify",
      run: () => verify(api, deps, vars.WEBHOOK_URL, say),
      onFailure: live,
    },
    {
      name: "tag",
      run: async () => {
        await exec("git", ["tag", "-a", tag, sha, "-m", `Release ${tag}`]);
        await exec("git", ["push", "origin", `refs/tags/${tag}`]);
      },
      onFailure: `Production is deployed and verified but not recorded. Finish by hand: git tag -a ${tag} ${sha} -m "Release ${tag}" (if missing), git push origin refs/tags/${tag}, then ${releaseCommand.join(" ")}`,
    },
    {
      name: "GitHub release",
      run: () => exec(releaseCommand[0] as string, releaseCommand.slice(1)),
      onFailure: `Production is deployed and tagged ${tag}. Finish by hand: ${releaseCommand.join(" ")}`,
    },
  ];
}

async function verify(api: Api, deps: ReleaseDeps, webhookUrl: string, say: (line: string) => void): Promise<void> {
  const status = await deps.postStatus(webhookUrl);
  if (status !== 401) throw new Error(`an unauthenticated POST to ${webhookUrl} returned ${status}, expected 401.`);
  say("  ✓ Unauthenticated POST rejected with 401");

  const info = await api.getWebhookInfo();
  if (info.url !== webhookUrl) throw new Error(`the webhook URL is ${info.url || "(none)"}, expected ${webhookUrl}.`);
  say(`  ✓ Webhook URL is ${webhookUrl}`);

  const allowed = info.allowed_updates ?? [];
  if (allowed.join(",") !== ALLOWED_UPDATES.join(",")) {
    throw new Error(`allowed_updates is [${allowed.join(", ")}], expected [${ALLOWED_UPDATES.join(", ")}].`);
  }
  say(`  ✓ allowed_updates is [${ALLOWED_UPDATES.join(", ")}]`);

  if (info.last_error_message) throw new Error(`Telegram reports a webhook delivery error: ${info.last_error_message}`);
  say("  ✓ No delivery error reported by Telegram");
}

const runCommand: RunCommand = (command, args, options = {}) =>
  new Promise((resolve) => {
    const output = options.capture ? "pipe" : "inherit";
    const child = spawn(command, args, { stdio: [options.input === undefined ? "inherit" : "pipe", output, output] });
    let captured = "";
    child.stdout?.on("data", (chunk: Buffer) => (captured += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (captured += chunk.toString()));
    child.on("error", (error) => resolve({ code: 127, output: error.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, output: captured }));
    if (options.input !== undefined) child.stdin?.end(options.input);
  });

function readOptionalFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    console.log(`${question}(no terminal to confirm in)`);
    return "";
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await prompt.question(question);
  } finally {
    prompt.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = await release(process.argv.slice(2), {
    run: runCommand,
    readFile: readOptionalFile,
    ask,
    telegram: (token) => new Api(token),
    postStatus: async (url) => (await fetch(url, { method: "POST", redirect: "manual" })).status,
    log: (line) => console.log(line),
  });
}
