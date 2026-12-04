---
title: Host the bot on Cloudflare Workers with D1
status: Accepted
date: 2026-12-02
tags: [infra, cost, technology-choice]
---

# 0001. Host the bot on Cloudflare Workers with D1

## Context and problem statement

We are building a Telegram bot for book clubs: each Telegram group is a club where members
add books, track their reading status, recommend books and set a shared club book. The
explicit requirement is to start as cheaply as possible. The candidates were Railway and
Cloudflare Workers.

Expected volume is low (at most hundreds of messages per day per group) and queries are
relational ("who is reading what in this club").

## Decision drivers

- **Cost:** zero cost at low usage; no paying for idle uptime.
- **Maintainability:** minimal operations (no servers, OS patching or database administration).
- **Scalability:** bursty, unpredictable traffic; scale-to-zero beats sizing a process.
- **Data model:** queries span members × books × statuses, so SQL is needed.

## Considered options

1. **Cloudflare Workers + D1 (SQLite), via webhook** — serverless with a generous free tier.
2. **Railway + Postgres, via long polling or webhook** — an always-on Node process.
3. **Cloudflare Workers + KV** — serverless, but key-value storage.

## Decision outcome

Chosen option: **"Cloudflare Workers + D1, via webhook"**, because it is the only option that
costs €0 at the expected volume (Workers Free: 100k requests/day; D1 Free: 5 GB per account,
500 MB per database), needs no operations, and D1 provides SQL for relational queries.

- Railway is rejected on cost: after the one-time $5 trial credit, the Free plan ($1/month of
  usage) does not cover an always-on process plus Postgres, so in practice it means the Hobby
  plan (~$5/month). Its advantages (long-running processes, long polling) are not needed here.
- Workers + KV is rejected because KV is not relational: every view ("readings per club",
  "readers per book") would need hand-maintained indexes.

Framework: **grammY** with `webhookCallback(bot, "cloudflare-mod")`, passing `botInfo` via
environment to avoid a `getMe` call on every request.

### Consequences

- **Good:** zero cost; deploy with `wrangler deploy`; scales to zero; SQL with D1 migrations.
- **Trade-offs:**
  - Updates can only be received via **webhook** (no persistent process for long polling).
  - The webhook URL is public: verify the `X-Telegram-Bot-Api-Secret-Token` header
    (configured with `secret_token` in `setWebhook`) and reject everything else.
  - Free plan limits: 10 ms CPU per invocation (I/O wait excluded), 50 subrequests per
    invocation, daily D1 row limits. Since 2026-09-01, D1 **returns errors** once the daily
    limit is exceeded (no overage billing), resetting at 00:00 UTC.
  - Telegram retries updates when the webhook fails or times out: all writes must be
    idempotent (`UNIQUE` keys + `INSERT … ON CONFLICT`).
  - Vendor lock-in to Workers/D1, mitigated by isolating infrastructure behind ports
    (see [0002](0002-use-hexagonal-architecture.md)).
- **Follow-ups:**
  - Store `BOT_TOKEN` and the webhook secret with `wrangler secret put`, never in `wrangler.toml`.
  - Slow work (e.g. link metadata extraction, see [0003](0003-add-books-by-mandatory-link.md))
    runs in `ctx.waitUntil()` after replying to Telegram.
  - Monitor D1 usage in the dashboard; move to Workers Paid ($5/month) if approaching limits.

## Links

- [0002. Use hexagonal architecture](0002-use-hexagonal-architecture.md)
- [0004. Isolate all data per club](0004-isolate-data-per-club.md)
- grammY on Cloudflare Workers: https://grammy.dev/hosting/cloudflare-workers-nodejs
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Workers limits: https://developers.cloudflare.com/workers/about/limits/
- Railway plans: https://docs.railway.com/pricing/plans
