---
title: Run local black-box e2e tests against the Worker with a fake Bot API
status: Proposed
date: 2026-12-02
tags: [maintainability, security, integration, tooling]
---

# 0005. Run local black-box e2e tests against the Worker with a fake Bot API

## Context and problem statement

We want to test the bot end to end, locally and in a CI pipeline, without deploying to
Cloudflare.

The current suite already covers most of the request path. The `workers` Vitest project runs
`src/worker.ts` inside workerd against a migrated D1 and sends real webhook requests with the
secret header (`test/worker/send-update.ts`). It stubs the global `fetch` for the Telegram Bot
API and for book pages (`test/worker/telegram-api.ts`). What it does **not** exercise is the
Worker as it is actually built and run:

- the bundle and configuration produced from `wrangler.toml` by Wrangler;
- D1 migrations applied with the Wrangler CLI (`wrangler d1 migrations apply`), as in production;
- bindings and secrets loaded the way `wrangler dev` loads them;
- real HTTP calls from the Worker to the Bot API instead of an in-process `fetch` spy.

Real Telegram behaviour (privacy mode, real update shapes, supergroup migration) is out of scope
for an automated suite. It is covered manually with a separate test bot, `wrangler dev` and a
`cloudflared` quick tunnel (`docs/SETUP.md`, "Local development"), which also needs no deploy.

## Decision drivers

- **Maintainability:** catch wiring, bundling and configuration regressions that unit and
  `workers` tests cannot see, without duplicating their business-logic coverage.
- **Cost:** no Cloudflare account, API token or paid feature in CI; Wrangler runs in local mode.
- **Security:** the test seam must not create a way to send `BOT_TOKEN` to an arbitrary host
  in production, and must not weaken the outbound-fetch guards of
  [ADR 0003](0003-add-books-by-mandatory-link.md).
- **Speed:** starting Wrangler and workerd is slow, so the layer must stay small.

## Considered options

1. **Black-box e2e against a locally started Worker with a fake Bot API** — start the Worker
   from `wrangler.toml` in local mode, POST updates to it over HTTP, and record the Bot API calls
   in a fake server that grammY reaches through a configurable `apiRoot`.
2. **Automated e2e against real Telegram (test environment + tunnel)** — drive a test user
   account through MTProto against a test bot pointing at a tunnelled local Worker.
3. **Cloudflare preview deployments** — deploy each branch to a preview Worker and test it there.
4. **Keep the current suite only** — rely on the `workers` project and manual checks.

## Decision outcome

Chosen option: **"Black-box e2e against a locally started Worker with a fake Bot API"**,
because it closes the one real gap (build, configuration and migrations as they run in
production) at no cost and runs unattended in CI.

- Option 2 is rejected: bots cannot send commands to other bots, so it needs a user account
  automated through MTProto and Telegram's separate test environment. That is heavy and flaky
  for a project this size; real Telegram stays a manual pre-release check.
- Option 3 is rejected: it requires deploying, which is what we want to avoid, plus Cloudflare
  credentials in CI.
- Option 4 leaves the configuration and bundling gap open.

Shape of the solution:

- **Worker:** started from `wrangler.toml` in local mode through Wrangler's programmatic API
  (`unstable_startWorker` or `createTestHarness`), on a random port with the inspector off.
- **D1:** a fresh local database per run, migrated with
  `wrangler d1 migrations apply DB --local --persist-to <tmp dir>`.
- **Fake Bot API:** a minimal Node HTTP server that records each method call and payload and
  answers `{ ok: true, result }` with plausible results (for example, `message_id` for
  `sendMessage`). Tests POST an `Update` with the secret header and assert on the recorded calls
  and on D1 rows. `grammy-emulate` may replace the hand-written server if it can deliver updates
  to an external webhook URL; that has not been verified.
- **Seam:** an optional binding `TELEGRAM_API_ROOT`, read in the composition root
  (`src/worker.ts`) and passed to grammY as `client: { apiRoot }`. It is set only in
  `.dev.vars` and in the e2e harness, never in `wrangler.toml` or as a production secret. The
  Worker accepts it only when its host is `localhost` or `127.0.0.1`; otherwise it ignores it.
- **Scope:** a few smoke tests (for example, `/book_add` happy path, a webhook without the
  secret returns 401, a duplicated update stores one Book). Business rules stay in the unit and
  `workers` projects.
- **Book pages:** the metadata adapter keeps its guards; local `http://localhost` pages are
  rejected by design. E2e tests either use links whose extraction outcome does not matter or
  assert only the fallback path. Extraction stays covered by the `workers` tests.
- **Command:** a separate `npm run test:e2e`, run in CI after `npm run check`.

### Consequences

- **Good:** the deployable artifact (bundle, `wrangler.toml`, CLI migrations, bindings) is
  tested before release; CI needs no Cloudflare credentials; the hexagonal boundaries are
  unchanged, since the seam lives in the composition root.
- **Trade-offs:**
  - A new configuration input, `TELEGRAM_API_ROOT`, decides where requests carrying
    `BOT_TOKEN` are sent. It is mitigated by the loopback-only check and by never declaring it
    in production.
  - Wrangler's programmatic API is marked `unstable_`, so Wrangler upgrades may break the
    harness.
  - The e2e run is slower than the rest of the suite, so it is kept out of `npm test`.
  - Real Telegram behaviour is still not covered automatically.
- **Follow-ups:**
  - Validate that the chosen Wrangler API starts this Worker with its D1 binding and the
    persisted local database; if so, move this ADR to `Accepted`.
  - Add a CI workflow (none exists yet) running `npm ci`, `npm run check` and
    `npm run test:e2e`.
  - Update `docs/ARCHITECTURE.md` (Testing), `docs/SETUP.md` and `.dev.vars.example` once
    implemented.
  - Keep a short manual checklist for real-Telegram acceptance with the test bot and tunnel.

## Links

- [0001. Host on Cloudflare Workers with D1](0001-host-on-cloudflare-workers-with-d1.md)
- [0002. Use hexagonal architecture](0002-use-hexagonal-architecture.md)
- [0003. Add books by mandatory link](0003-add-books-by-mandatory-link.md)
- grammY `ApiClientOptions.apiRoot`: https://grammy.dev/ref/core/apiclientoptions
- grammY emulator plugin: https://grammy.dev/plugins/grammy-emulate
- Wrangler programmatic API: https://developers.cloudflare.com/workers/wrangler/api/
