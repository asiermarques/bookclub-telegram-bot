# CLAUDE.md

Telegram bot for book clubs: each Telegram group is a **club** where members add books,
track their reading status, recommend books and pick a shared club book. Think "Goodreads,
but inside a group chat".

## Language rule (mandatory)

**Everything written to the repository must be in English**, regardless of the language
used in the conversation:

- All documentation: `docs/**` (PRODUCT, ARCHITECTURE, ADRs, glossary), `README.md`, this file.
- Code: identifiers, comments, log messages, error messages, test names.
- Commit messages, PR titles and descriptions, issue titles and bodies.

Conversation with the user may happen in any language (often Spanish); translate decisions
into English when recording them. If you find a document or comment in another language,
translate it as part of the change that touches it.

Exception: user-facing bot copy (messages shown in Telegram) follows the product decision on
bot UI language — see open questions in `docs/PRODUCT.md`. Keep that copy isolated in the
Telegram adapter, never in the domain.

## Source of truth

Read these before designing or implementing anything, and keep them consistent with the code:

- `docs/PRODUCT.md` — scope, features, commands, non-goals.
- `docs/ARCHITECTURE.md` — stack, layering, data model, security constraints.
- `docs/adr/*.md` — accepted architecture decisions. Do not contradict an accepted ADR;
  propose a superseding ADR instead.

Use the domain terms defined in `docs/PRODUCT.md` (Club, Member, Book, Reading, Reading
status, Recommendation, Club book). Do not introduce synonyms (e.g. "group" for Club in
domain code, "entry" for Reading).

## Architecture rules

- Hexagonal architecture (ADR 0002). `src/domain/` and `src/application/` must not import
  `grammy`, Cloudflare/D1 types, or call `fetch`. Infrastructure lives in `src/adapters/`.
- Dependencies are wired by hand in `src/worker.ts`. No DI container.
- Ports are shaped by use-case needs, not generic CRUD repositories.

## Security rules

- Every repository operation takes a `ClubId`; every business table is keyed by `chat_id`
  (ADR 0004). No cross-club queries.
- `ClubId` comes only from `ctx.chat.id`, never from command arguments or `callback_data`.
- Reject webhook requests whose `X-Telegram-Bot-Api-Secret-Token` header does not match.
- Secrets (`BOT_TOKEN`, webhook secret) only via `wrangler secret put`; never in
  `wrangler.toml`, code, or docs.
- Fetching user-supplied URLs must go through the metadata adapter and its guards (ADR 0003).
- Always use D1 prepared statements with `.bind()`; never interpolate into SQL.
- Escape all user-supplied or extracted text before rendering with `parse_mode: HTML`.

## Prohibited patterns

- Business logic inside grammY handlers.
- Long-running work in the webhook request path; use `ctx.waitUntil()`.
- Non-idempotent writes (Telegram retries updates): use `UNIQUE` keys + `INSERT … ON CONFLICT`.
- Committing secrets, `.dev.vars`, `.release.vars` or `wrangler.toml`. `wrangler.toml` is git-ignored and holds
  per-deployment IDs (`database_id`); shared config goes in `wrangler.example.toml`, which the
  Worker tests use.

## Commands

- `npm run check` — typecheck + lint + all tests (run before declaring work done).
- `npm test` — Vitest: `unit` project (Node) and `workers` project (workerd + D1). Filter with
  `npx vitest run --project unit` or a path.
- `npm run lint` / `npm run typecheck`.
- `npm run dev` — local Worker (`wrangler dev`, secrets from `.dev.vars`).
- `npm run db:migrate:local` / `npm run db:migrate:remote` — apply D1 migrations.
- `npm run deploy` — `wrangler deploy`.
- `npm run release <MAJOR.MINOR.PATCH>` — full production release from a clean, synced `main`
  (check, remote migrations, deploy, bot setup, `BOT_INFO`, verification, tag + GitHub release).
  Reads production secrets from the git-ignored `.release.vars`. Run it locally only.
- `npm run bot:setup` — one-off webhook + command registration. Full setup and
  deploy guide: `docs/SETUP.md`.

There is no end-to-end suite against real Telegram; Worker-level tests live in `test/worker/`.
Add new `/book_*` commands to `src/adapters/inbound/telegram/commands.ts` and new club-owned
tables to `D1ClubMigration`.

## Versioning

- Every implemented feature (a `.workflow/` requirement, or any new user-facing capability) bumps
  the minor version in `package.json`, as part of the same change:
  `npm version minor --no-git-tag-version` (it updates `package-lock.json` too).
- Always pass `--no-git-tag-version`: tags are created only by `npm run release`, after a
  verified deploy. Never create `v*` tags by hand.
- Release with the version in `package.json`: `npm run release <that version>`.
