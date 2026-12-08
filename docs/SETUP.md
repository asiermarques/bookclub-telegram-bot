# Setup and deployment guide

How to create everything the bot needs and put it in production, from an empty Cloudflare
account to a working bot in a Telegram group. It also covers local development, releases,
secret rotation and troubleshooting.

The architecture behind these steps is in [ARCHITECTURE.md](ARCHITECTURE.md) and
[ADR 0001](adr/0001-host-on-cloudflare-workers-with-d1.md).

## What you will create

| Piece | Where | Name / value |
|---|---|---|
| Telegram bot | @BotFather | Any name; privacy mode **on** |
| Worker | Cloudflare Workers | `book-club-bot` (from `wrangler.toml`) |
| Database | Cloudflare D1 | `book-club-bot`, bound to the Worker as `DB` |
| Secret `BOT_TOKEN` | Worker secret | The token @BotFather gives you |
| Secret `WEBHOOK_SECRET` | Worker secret | A random string you generate |
| Secret `BOT_INFO` | Worker secret | JSON printed by `npm run bot:setup` |
| Secret `BOT_OPERATORS` | Worker secret | Telegram user ids of the Bot operators, comma-separated |
| Webhook + command list | Telegram | Registered by `npm run bot:setup` |

```
Telegram ──POST update + X-Telegram-Bot-Api-Secret-Token──▶ Worker (book-club-bot) ──▶ D1 (DB)
                                                               └──▶ book pages (metadata fetch)
```

Secrets only ever go through `wrangler secret put` (or `.dev.vars` locally). Never write them
into `wrangler.toml`, code, docs, commit messages or issues.

## Prerequisites

- **Node.js 22.6 or later** (the setup script uses `node --experimental-strip-types`).
- A **Cloudflare account**. The Workers free plan is enough to start.
- A **Telegram account** to talk to @BotFather and to test in a group.
- `openssl` (or any other way to generate a random string).
- The repository dependencies installed and the checks green:

  ```sh
  npm install
  npm run check
  ```

Wrangler is a dev dependency, so every `npx wrangler …` command below uses the project's
version.

## 1. Create the Telegram bot

In Telegram, open a chat with **@BotFather**:

1. Send `/newbot`, choose a display name and a username ending in `bot`.
2. Copy the **token** it returns. Treat it as a password: anyone with it controls the bot.
3. Leave **privacy mode on** (the default). Check with `/mybots` → your bot → *Bot Settings* →
   *Group Privacy*: it must say privacy mode is **enabled**. The bot only needs commands,
   mentions and replies to its own messages; it must not read the rest of the group's chat.
4. Under *Bot Settings* → *Allow Groups?*, make sure groups are **allowed**.
5. Optional: set a description and picture with `/setdescription` and `/setuserpic`.

Do **not** set the command list in @BotFather. `npm run bot:setup` registers it from
`src/adapters/inbound/telegram/commands.ts`, so the code stays the source of truth.

## 2. Log in to Cloudflare

```sh
npx wrangler login     # opens the browser to authorize Wrangler
npx wrangler whoami    # confirms the account Wrangler will deploy to
```

If you belong to several accounts, `whoami` lists them. Pick the right one by setting
`account_id` in `wrangler.toml` or `CLOUDFLARE_ACCOUNT_ID` in your shell.

In CI, skip `login` and set `CLOUDFLARE_API_TOKEN` (a token with *Workers Scripts: Edit* and
*D1: Edit*) and `CLOUDFLARE_ACCOUNT_ID` instead.

## 3. Create the D1 database

The Wrangler configuration lives in `wrangler.toml`, which is git-ignored so your
deployment's identifiers stay out of the repository. Create it from the committed template:

```sh
cp wrangler.example.toml wrangler.toml
```

Then create the database:

```sh
npx wrangler d1 create book-club-bot
```

Wrangler prints the new database's `database_id`, and may offer to add the binding to
`wrangler.toml` for you. Either way, the result must be a **single** `[[d1_databases]]` block
that keeps the binding name `DB` and the `migrations_dir`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "book-club-bot"
database_id = "<the id Wrangler printed>"
migrations_dir = "migrations"
```

If Wrangler appended a second block, merge its `database_id` into the existing one and delete
the duplicate. The `database_id` is an identifier, not a secret, but it is specific to your
deployment, so it lives only in your local `wrangler.toml`. Keep a copy somewhere safe (or
recover it later with `npx wrangler d1 list`); in CI, generate `wrangler.toml` from the
template before deploying.

If you change anything else that every deployment needs (a new binding, a newer
`compatibility_date`), change `wrangler.example.toml` too: the tests run against it.

Then create the tables:

```sh
npm run db:migrate:remote
```

It lists the pending files in `migrations/` and asks for confirmation. To check the result:

```sh
npx wrangler d1 migrations list DB --remote                 # should say nothing is pending
npx wrangler d1 execute DB --remote --command "SELECT name FROM sqlite_master WHERE type = 'table'"
```

## 4. Deploy the Worker

```sh
npm run deploy
```

The first time, Wrangler may ask you to pick a `workers.dev` subdomain for your account. When
it finishes it prints the Worker's URL, for example:

```
https://book-club-bot.<your-subdomain>.workers.dev
```

Keep that URL: it is the webhook URL. Until the secrets are set, the Worker answers every
request with `401 Unauthorized`, which is safe because Telegram does not know about it yet.

## 5. Set the secrets

Generate the webhook secret. Telegram only accepts 1–256 characters from `A–Z`, `a–z`, `0–9`,
`_` and `-`; a hex string fits:

```sh
openssl rand -hex 32
```

Store the token and the webhook secret in the Worker. Each command prompts for the value, so it
never lands in your shell history:

```sh
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
```

Each `secret put` deploys a new version of the Worker straight away; there is no separate
deploy step. `BOT_INFO` comes in step 6, because it is produced by the setup script.

**Bot operators.** Only groups to which a Bot operator adds the bot are authorized as clubs
(see "Club access" in [PRODUCT.md](PRODUCT.md)). Bot operators are identified by their numeric
Telegram user id, not their `@username`, which can change. To find yours:

- **Telegram Desktop** (works at any time): turn on *Settings → Advanced → Experimental
  settings → Show Peer IDs in Profile*. Your profile, and anyone else's, then shows the numeric
  id. The experimental menu can change between app versions.
- **`getUpdates`** (only before step 6: once the webhook is set, it answers with a 409 error):
  send any message to your bot in a private chat, then:

  ```sh
  read -rs "BOT_TOKEN?Bot token: "; echo
  curl -s "https://api.telegram.org/bot${BOT_TOKEN}/getUpdates"   # your id is message.from.id
  ```

Store one id, or several separated by commas:

```sh
npx wrangler secret put BOT_OPERATORS   # e.g. 123456789 or 123456789,987654321
```

If `BOT_OPERATORS` is missing or any entry isn't a numeric id, nobody is a Bot operator and no
group can be authorized.

## 6. Register the webhook and the commands

`npm run bot:setup` does three things, using the bot token:

1. `setWebhook` with the Worker URL, the `secret_token`, and `allowed_updates` limited to
   `message`, `callback_query` and `my_chat_member` (the bot being added to or removed from a group).
2. `setMyCommands` for all group chats (every `/book_*` command, so they autocomplete).
   Re-run it after an upgrade that adds commands.
3. `getMe`, printed as one line of JSON: that is the `BOT_INFO` value.

Read the values into the shell without echoing them, so they don't end up in the history:

```sh
read -rs "BOT_TOKEN?Bot token: "; echo           # zsh; in bash: read -rsp "Bot token: " BOT_TOKEN; echo
read -rs "WEBHOOK_SECRET?Webhook secret: "; echo # the same value you stored in step 5
export BOT_TOKEN WEBHOOK_SECRET
WEBHOOK_URL=https://book-club-bot.<your-subdomain>.workers.dev/ npm run bot:setup
```

Copy the JSON line it prints and store it:

```sh
npx wrangler secret put BOT_INFO   # paste the JSON line
unset BOT_TOKEN WEBHOOK_SECRET
```

Do this right after `bot:setup`. Until `BOT_INFO` exists, updates that reach the Worker fail
with a 500; Telegram keeps them and retries, so nothing is lost, but don't test the bot in
that window.

## 7. Verify

**The Worker rejects unauthenticated calls:**

```sh
curl -i -X POST https://book-club-bot.<your-subdomain>.workers.dev/
# HTTP/2 401
```

**Telegram can reach the webhook.** With `BOT_TOKEN` in your environment (see step 6):

```sh
curl -s "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
```

Check that `url` is the Worker URL, `allowed_updates` is `["message","callback_query","my_chat_member"]`, and
that there is no `last_error_message`. A growing `pending_update_count` means the Worker is
failing (see [Troubleshooting](#troubleshooting)).

**The bot works in a group:**

1. Create a test group and add the bot **from a Bot operator's account**. Check that the group
   is authorized:

   ```sh
   npx wrangler d1 execute DB --remote --command "SELECT * FROM club_authorizations"
   ```
2. Send `/book_add <link>` with a link to a book page from a shop or catalogue that publishes
   book data (schema.org JSON-LD or OpenGraph). The group sees only the announcement, with the
   link's preview; a few seconds later the bot edits it with the title and author.
3. Send `/book_add` with a link to a page that has no book data. The bot asks you, and only
   you, to reply with `Title — Author`.
4. Send `/book_add` alone. Only you see a prompt asking for the link, with **Cancel**. Answer it
   with a link: the group sees only the announcement. Send `/book_add` again and tap Cancel.
5. Send `/book_remove` and tap the Book. It is removed.
6. Mention the bot (`@<bot_username> add <link>`), and check that it behaves like `/book_add`.
7. Send the bot a private message. It answers that it is private and only works in groups
   authorized by its operators.
8. From an account that isn't a Bot operator, add the bot to another test group. It posts a
   short "private bot" notice and leaves.

**Logs** stream live with:

```sh
npx wrangler tail
```

Two behaviours have not yet been checked against real Telegram, so test them here:

- Telegram may not deliver plain `@bot …` mentions to a bot with privacy mode on.
- When a group becomes a supergroup, its Books should still be there afterwards. In a
  throwaway basic group, turning on *Chat history for new members* upgrades it.

## Local development

Local runs use a local D1 file and the same code, with secrets taken from `.dev.vars`
(git-ignored):

```sh
cp wrangler.example.toml wrangler.toml   # if you don't have one yet; no database_id needed locally
cp .dev.vars.example .dev.vars   # fill in BOT_TOKEN, WEBHOOK_SECRET and BOT_INFO
npm run db:migrate:local
npm run dev                      # http://localhost:8787
```

Telegram can only call public HTTPS URLs, so to receive real updates locally:

1. Create a **separate test bot** in @BotFather. A bot has a single webhook, so pointing the
   production bot at your laptop would take it offline for everyone.
2. Expose the local Worker with a tunnel, for example
   `cloudflared tunnel --url http://localhost:8787`, which prints an `https://…trycloudflare.com`
   URL.
3. Run `npm run bot:setup` with the test bot's token, your local `WEBHOOK_SECRET` and the
   tunnel URL, and put the printed JSON in `BOT_INFO` in `.dev.vars`.

Most work doesn't need any of this: `npm test` runs the Worker against a real local D1 and a
stubbed Telegram API (`test/worker/`).

## Releasing a new version

Releases run from your machine with one command. The repository is public, so a hosted CI
pipeline would publish its logs; the release command keeps them local.

**Once:** create the git-ignored secrets file from the template and fill it in with the
production values (the same token and webhook secret stored in the Worker in step 5, and the
Worker URL with `https://` and a trailing slash):

```sh
cp .release.vars.example .release.vars
```

It is deliberately not called `.dev.vars.production`: Wrangler reads `.dev.vars.<env>` files, and
production secrets must never reach local development. The file only feeds the release command;
secrets still reach the Worker only through `wrangler secret put`. You also need Wrangler logged
in to the production account (`npx wrangler whoami`) and the GitHub CLI authenticated
(`gh auth status`).

**Each release**, from an up-to-date `main`, pick the next version (`MAJOR.MINOR.PATCH`) and run:

```sh
npm run release 1.2.0
```

It first checks, without changing anything, that:

- the version is `MAJOR.MINOR.PATCH` and the tag `v1.2.0` doesn't exist locally or on `origin`;
- `wrangler.toml` has the `DB` binding with a `database_id` (step 3);
- `.release.vars` has `BOT_TOKEN`, `WEBHOOK_SECRET` and an `https://` `WEBHOOK_URL`;
- the checkout is on `main`, has no uncommitted changes and matches `origin/main`;
- `gh` is authenticated, and the remote D1 migrations can be listed.

Then it shows the plan (commit, tag, Worker URL, pending migrations, steps) and asks once. Only
`yes` continues; anything else changes nothing. After that it runs, in order and unattended:

1. **check** — `npm run check`.
2. **migrate** — `npx wrangler d1 migrations apply DB --remote --force` (no second prompt).
3. **deploy** — `npx wrangler deploy`.
4. **bot setup** — what `npm run bot:setup` does (step 6), on every release.
5. **store BOT_INFO** — the `getMe` JSON goes to `npx wrangler secret put BOT_INFO` on stdin.
6. **verify** — an unauthenticated `POST` gets `401`, and `getWebhookInfo` reports the Worker URL,
   the registered `allowed_updates` and no `last_error_message` (step 7, automated).
7. **tag** — an annotated tag `v1.2.0` on the commit shown in the plan, pushed to `origin`.
8. **GitHub release** — `gh release create v1.2.0 --verify-tag --generate-notes`, so the release
   page lists the commits since the previous tag.

The bot token and webhook secret never appear in its output. The command does **not** do the
manual upgrade steps some versions need (the notes below): read them before releasing.

**When a step fails**, the release stops there and prints what completed, what failed and what to
do next. It never tags or creates a GitHub release for a failed run. Re-running it with the same
version is safe: applied migrations are skipped, and deploy, bot setup and `BOT_INFO` are
repeatable.

| Failed step | State of production | Next step |
|---|---|---|
| check | Untouched | Fix the checks; run the release again |
| migrate | Not deployed; migrations before the failing one stay applied | Fix the migration; run the release again |
| deploy | Migrations applied; previous Worker probably still live | Run the release again |
| bot setup, store BOT_INFO, verify | **New version live** | Fix and run the release again, finish by hand (steps 6–7), or `npx wrangler rollback` |
| tag | Live and verified, not recorded | Run the printed `git tag` / `git push` / `gh release create` commands |
| GitHub release | Live, verified and tagged | Run the printed `gh release create` command |

**By hand** (fallback, or to understand what the command does):

```sh
npm run check               # must be green
npm run db:migrate:remote   # only if there are new files in migrations/
npm run deploy
```

Apply migrations **before** deploying, and keep them backward compatible (add columns and
tables; don't rename or drop what the running version still uses). For a short time the old
code runs against the new schema.

When releasing by hand, run `npm run bot:setup` again (and store its output as `BOT_INFO`) when:

- `src/adapters/inbound/telegram/commands.ts` changes (new or renamed commands);
- the handled update types change (`ALLOWED_UPDATES` in `scripts/setup-bot.ts`);
- the Worker URL changes;
- you renamed the bot in @BotFather.

Re-running it is harmless; `npm run release` always does.

The upgrade notes below list the commands by hand; `npm run release` covers their
`db:migrate:remote`, `deploy` and `bot:setup` parts, but not the other steps.

**Upgrading a deployment from before the private Shelf (requirement 003).** The release adds a
migration (`0007`, an index) and makes `/book_shelf` an ephemeral command: run
`npm run db:migrate:remote`, then `npm run deploy`, then re-run `npm run bot:setup` so Telegram
registers `/book_shelf` as ephemeral. Until then, `/book_shelf` keeps working publicly. Check it
in a real group: send `/book_shelf` from one account and confirm another account sees nothing.

**Upgrading a deployment from before private book addition (requirement 007).** The release adds
a migration (`0008`, the `add_book_dialogs` table) and makes `/book_add` an ephemeral command: run
`npm run db:migrate:remote`, then `npm run deploy`, then re-run `npm run bot:setup` so Telegram
registers `/book_add` as ephemeral. Then check step 4 of "The bot works in a group" on a current
client: if the bot never reacts to your answer to its private prompt, look in `npx wrangler tail`
for an "Unhandled ephemeral message" line (it tells how Telegram delivered the answer, never its
text) and report it — requisites 007, Spike part 2.

**Upgrading a deployment from before Club access (requirement 004).** The release adds a
migration, a secret and an update type:

1. Set `BOT_OPERATORS` (step 5).
2. `npm run db:migrate:remote`, then `npm run deploy`.
3. Re-run `npm run bot:setup` so Telegram starts sending `my_chat_member`.
4. In every group that should stay a club, a Bot operator removes the bot and adds it again.
   The club's books are kept.

> [!WARNING]
> The release that refuses unauthorized groups (004 slice 2) makes the bot leave every group
> that isn't authorized the next time anyone there uses it. Deploy it only after steps 1–4 above
> are done, with a Bot operator configured, in a separate, earlier release. If `BOT_OPERATORS`
> is missing or malformed, the bot leaves every group. A group it left keeps its books: a Bot
> operator adding the bot back makes it a club again.

Rolling back: `npx wrangler deployments list` shows recent versions, and
`npx wrangler rollback` returns to the previous one. Rollbacks don't undo D1 migrations.

## Rotating secrets

- **Webhook secret:** generate a new value, `npx wrangler secret put WEBHOOK_SECRET`, then run
  `npm run bot:setup` with the new value straight away. In the meantime Telegram's calls get a
  401 and are retried, so nothing is lost.
- **Bot token** (if it leaks): in @BotFather, `/mybots` → your bot → *API Token* →
  *Revoke current token*. Then `npx wrangler secret put BOT_TOKEN` with the new token, and run
  `npm run bot:setup` with it.
- **`BOT_INFO`** only needs refreshing when the bot's name, username or settings change.

`npx wrangler secret list` shows which secrets are set, never their values.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `getWebhookInfo` shows `401 Unauthorized` | `WEBHOOK_SECRET` in the Worker differs from the one given to `bot:setup` | Set the secret again and re-run `bot:setup` with the same value |
| `getWebhookInfo` shows `500` | `BOT_INFO` missing or not valid JSON, or a D1 error | `npx wrangler tail`; re-store `BOT_INFO`; check migrations are applied |
| `no such table: books` in the logs | Remote migrations not applied | `npm run db:migrate:remote` |
| `Couldn't find a D1 DB with the name or binding 'DB'` | `wrangler.toml` is missing, has no `database_id`, or uses a binding other than `DB` | Create it from `wrangler.example.toml` and fix the `[[d1_databases]]` block (step 3) |
| Commands don't show in the group's `/` menu | `bot:setup` not run, or the Telegram client is caching | Re-run `bot:setup`; reopen the chat |
| Bot ignores `@bot add …` | Telegram doesn't deliver plain mentions with privacy mode on | Use `/book_add`; see the verification note in step 7 |
| Bot doesn't edit its "fetching details" message | The book page blocked the request or took too long | Expected: the bot asks the adder for `Title — Author` instead |
| Bot never answers in a group | Webhook not set, or set for a different bot | `getWebhookInfo` with the right token; re-run `bot:setup` |
| No `club_authorizations` row after adding the bot | `BOT_OPERATORS` missing or malformed, the adder isn't in it, or `allowed_updates` lacks `my_chat_member` | Check the secret (numeric ids, comma-separated); re-run `bot:setup`; remove and re-add the bot |
| Bot says it's private and leaves my group | The group isn't authorized: the bot was added by someone who isn't a Bot operator, or was in the group before Club access existed and nobody re-added it | A Bot operator adds the bot to the group (its books are kept); check `BOT_OPERATORS` contains their numeric id |

## Tearing down

```sh
curl -s "https://api.telegram.org/bot${BOT_TOKEN}/deleteWebhook"
npx wrangler delete                   # removes the Worker and its secrets
npx wrangler d1 delete book-club-bot  # deletes all club data, irreversibly
```

To delete the bot itself, send `/deletebot` to @BotFather.
