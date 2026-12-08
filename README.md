# Book club bot

A Telegram bot that turns a group chat into a book club: members add books by link, and (soon)
track what they read. See `docs/USER_GUIDE.md` for how to use it, `docs/PRODUCT.md` for scope
and `docs/ARCHITECTURE.md` for the design.

Runs on Cloudflare Workers + D1, built with grammY and TypeScript.

## Develop

```sh
npm install
npm run check        # typecheck + lint + tests
```

## Deploy

The full guide is in [`docs/SETUP.md`](docs/SETUP.md). It covers the Telegram bot, the
Cloudflare Worker and D1 database, secrets, webhook registration, local development with a
test bot, releases, secret rotation and troubleshooting. In short:

```sh
cp wrangler.example.toml wrangler.toml    # git-ignored; holds your database_id
npx wrangler d1 create book-club-bot      # put the database_id in wrangler.toml
npm run db:migrate:remote
npm run deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler secret put BOT_OPERATORS     # your Telegram user id (comma-separated for several)
WEBHOOK_URL=https://<worker>.workers.dev/ npm run bot:setup   # needs BOT_TOKEN and WEBHOOK_SECRET in the env
npx wrangler secret put BOT_INFO          # the JSON that bot:setup printed
```

Later releases are one local command from an up-to-date `main` (checks, migrations, deploy, bot
setup, verification, tag and GitHub release), with production secrets in the git-ignored
`.release.vars`:

```sh
cp .release.vars.example .release.vars    # once; fill in the production values
npm run release 1.2.0
```
