# Architecture

## Stack

| Concern | Choice | Decision |
|---|---|---|
| Runtime / hosting | Cloudflare Workers (module syntax) | [ADR 0001](adr/0001-host-on-cloudflare-workers-with-d1.md) |
| Database | Cloudflare D1 (SQLite) with D1 migrations | [ADR 0001](adr/0001-host-on-cloudflare-workers-with-d1.md) |
| Telegram framework | grammY, `webhookCallback(bot, "cloudflare-mod")` | [ADR 0001](adr/0001-host-on-cloudflare-workers-with-d1.md) |
| Language | TypeScript | — |
| Structure | Hexagonal (ports and adapters) | [ADR 0002](adr/0002-use-hexagonal-architecture.md) |
| Book metadata | Link extraction: ISBN → Open Library, JSON-LD, OpenGraph | [ADR 0003](adr/0003-add-books-by-mandatory-link.md) |
| Tenancy | Everything scoped per club (`chat_id`) | [ADR 0004](adr/0004-isolate-data-per-club.md) |
| Tests | Vitest; `@cloudflare/vitest-pool-workers` for adapter integration tests | [ADR 0002](adr/0002-use-hexagonal-architecture.md) |

## Request flow

```
Telegram ──POST update──▶ Worker fetch (src/worker.ts)
                           │ 1. verify X-Telegram-Bot-Api-Secret-Token, else 401
                           │ 2. build adapters + use cases (composition root)
                           ▼
                   Telegram inbound adapter (grammY)
                           │ derive ClubId from ctx.chat.id
                           │ migration / my_chat_member service updates → their use cases
                           │ gate: CheckClubAuthorization (one D1 lookup by chat_id);
                           │   not authorized → notice + leaveChat, stop
                           │ parse /book_* command, mention, reply or callback query
                           ▼
                   Application use case ──▶ ports ──▶ D1 adapter
                           │                    └──▶ metadata adapter (HTTP, via ctx.waitUntil)
                           ▼
                   Telegram adapter renders reply (escaped HTML, inline keyboards)
```

Slow work (link metadata extraction) runs in `ctx.waitUntil()`: the bot replies immediately
and edits the message when the work finishes, so the webhook answers fast and Telegram does
not retry.

## Layers and dependency rule

```
src/
  domain/               # entities, value objects, invariants. No external imports.
  application/          # use cases + the ports they need
    ports/
  adapters/
    inbound/telegram/   # grammY handlers, command parsing, keyboards, user-facing copy
    outbound/d1/        # repository implementations on D1
    outbound/metadata/  # URL normalization, guarded fetch, ISBN/JSON-LD/OpenGraph extraction
  worker.ts             # composition root; manual wiring, no DI container
migrations/             # D1 SQL migrations (applied in order by wrangler and by the tests)
scripts/setup-bot.ts    # one-off: setWebhook (secret_token) + setMyCommands; prints BOT_INFO
scripts/release.ts      # local production release: check → migrate → deploy → bot setup → BOT_INFO → verify → tag
test/
  support/              # in-memory port doubles, grammY test harness, update builders
  worker/               # Worker-level tests: real D1 (Miniflare), Telegram API stubbed
  lint/                 # proves the dependency rule fails lint
```

- Dependencies point inward: `adapters → application → domain`.
- `domain/` and `application/` never import `grammy`, `cloudflare:*`/`@cloudflare/*` or
  adapters, and never use `fetch` or `HTMLRewriter`. Enforced by ESLint (`no-restricted-imports`,
  `no-restricted-globals` in `eslint.config.js`), proven by `test/lint/dependency-rule.test.ts`.
- Use cases return discriminated results (`{ kind: "added" | "already_in_club" | … }`); the
  Telegram adapter maps each kind to copy. All user-facing copy lives in
  `adapters/inbound/telegram/copy.ts`.

### Use cases

Implemented (feature 001): `AddBook`, `FetchBookMetadata` (automatic extraction, run in
`ctx.waitUntil`), `RequestBookDetails` + `CompleteBookMetadata` (manual "Title — Author"
fallback), `ListBooksAddedBy` + `RemoveBook`, `MigrateClub` (supergroup upgrade).
Feature 004: `AuthorizeClub` (the bot was added: authorized only if the adder is a Bot operator,
from the `BotOperators` domain value), `RevokeClubAuthorization` (the bot left or was removed)
and `CheckClubAuthorization` (the gate in front of every group interaction).
Feature 005: `ListShelfBooks` (one page of the Club's Books, or of those one Member added, newest
first, with the page's Rating summaries since 010; out-of-range pages are clamped to the last one). It also pages the keyboards of the
Reading status commands.
Feature 002: `SetReadingStatus` (the tapper's status on a Book of the Club, replacing any previous
one; records the Member's name) and `ClearReadingStatus` (deletes the tapper's Reading on a Book).
Feature 007: `OpenAddBookDialog` (a bare private `/book_add`: the bot waits for the Member's link,
one dialog per Member and Club), `AnswerAddBookDialog` (adds the Book through `AddBook`, closing the
dialog only when it is added; `no_dialog` when the Member has none open) and `CancelAddBookDialog`
(closes the Member's dialog, idempotent), over the `AddBookDialogs` port.
Feature 003: `ListShelfReadings` (one page of the Reading now or History view: the Club's
Readings with the view's statuses, one item per Book and status with its Members, 10 per page,
clamped like `ListShelfBooks`; `no_books` for a Club without Books).
Feature 008: `PickBookToRecommend` (the picked Book, if still in the Club, for the star picker),
`RecommendBook` (the tapper's Recommendation of a Book of the Club with a `Rating`, 1–5 from the
domain's `toRating`; `recommended` the first time, `rating_updated` after, records the Member's
name) and `WithdrawRecommendation` (deletes it, only when the tapper is the recommender the button
names). The Book keyboard is paged by `ListShelfBooks`.
Feature 010: `ListShelfRecommendations` (one page of the Shelf's Recommended view: the Club's
recommended Books best rated first, each with its `RatingSummary` and recommenders' Ratings, 10 per
page, clamped like `ListShelfBooks`; `no_books` for a Club without Books).

Planned: `SetClubBook`, `GetClubBook`.

### Ports

| Port | Purpose | Adapter |
|---|---|---|
| `BookRepository` | Books of a club; lookup by id / canonical URL / ISBN / details request; adder's books; count and pages newest first (optionally one adder's); removal (with the Book's Readings and Recommendations, one batch) | D1 (`D1BookRepository`) |
| `ReadingRepository` | Set a Member's status on a Book (upsert, only while the Book is in the Club, in one statement) and clear it; count and page the Club's Readings with some statuses grouped by Book and status, with the Members' current names (the Shelf's Reading views) | D1 (`D1ReadingRepository`) |
| `MemberDirectory` | Member display names (record; look up, e.g. to name a Member's list on the Shelf) | D1 (`D1MemberDirectory`) |
| `ClubMigration` | Move all club-owned rows to a new `chat_id`, idempotently | D1 (`D1ClubMigration`) |
| `ClubAuthorizations` | Grant (idempotent), revoke and check a group's authorization as a Club | D1 (`D1ClubAuthorizations`) |
| `BookMetadataExtractor` | URL → title, author, cover, ISBN (raw; normalized in the domain) | HTTP (`LinkMetadataExtractor`, guarded fetch + `HTMLRewriter`) |
| `Clock`, `IdGenerator` | Current time; Book ids (`crypto.randomUUID`) | Composition root |
| `RecommendationRepository` | Save a Member's Recommendation of a Book with its Rating (only while the Book is in the Club; says `created` or `updated` from the write itself) and withdraw it; Rating summaries (average, count) of some Books; count and page the Club's recommended Books best rated first, with the recommenders' current names and Ratings (the Shelf, 010) | D1 (`D1RecommendationRepository`) |
| `ClubBookRepository` | Active club book and its history (planned) | D1 |

Every repository method takes a `ClubId` as a required argument.

## Data model

Every business table is keyed by `chat_id` (ADR 0004). `members`, `books` (migrations
`0001`–`0003`), `club_authorizations` (`0004`), `readings` (`0006`, `0007`), `add_book_dialogs`
(`0008`) and `recommendations` (`0009`) exist; the rest is still a draft.

```sql
members         (user_id PK, display_name, updated_at)            -- identity only, never queried across clubs
books           (chat_id, id, canonical_url, isbn NULL, title NULL, author NULL, cover_url NULL,
                 metadata_status,                                  -- pending | extracted | manual | failed
                 added_by, added_at,
                 details_request_id NULL,                          -- bot prompt asking the adder for "Title — Author"
                 PRIMARY KEY (chat_id, id),
                 UNIQUE (chat_id, canonical_url))
                 -- plus partial UNIQUE (chat_id, isbn) and (chat_id, details_request_id) WHERE NOT NULL
                 -- isbn is always stored as ISBN-13 so ISBN-10 and ISBN-13 links dedupe together
                 -- indexes (chat_id, added_at DESC, id DESC) and (chat_id, added_by, added_at DESC, id DESC)
                 -- serve the Shelf's pages (0005)
club_authorizations (chat_id PK, authorized_by, authorized_at)    -- groups a Bot operator added the bot to;
                                                                  -- read by the gate on every group interaction
readings        (chat_id, user_id, book_id, status, updated_at,   -- status: want_to_read | reading | finished | abandoned
                 PRIMARY KEY (chat_id, user_id, book_id))          -- one Reading per Member and Book
                 -- index (chat_id, book_id); deleted with their Book, moved with it on a supergroup upgrade
                 -- covering index (chat_id, status, book_id, updated_at) serves the Shelf's Reading
                 -- views (0007): each tap reads the Club's Readings with the view's statuses (two
                 -- index scans: count and page) plus the page's Books and Members
add_book_dialogs (chat_id, user_id, opened_at,                  -- a Member's open add-book dialog (007):
                 PRIMARY KEY (chat_id, user_id))                   -- the bot waits for their link; deleted when a
                 -- Book is added from it or on Cancel, moved on a supergroup upgrade. Needed because the
                 -- answer arrives in a later webhook request and may not say which prompt it answers
recommendations (chat_id, book_id, user_id, rating, created_at, updated_at,   -- rating: 1..5 (CHECK)
                 PRIMARY KEY (chat_id, book_id, user_id))          -- one Recommendation per Member and Book (008)
                 -- deleted with their Book (the key's prefix serves that delete), moved with it on a
                 -- supergroup upgrade. A save is one batch: INSERT … SELECT FROM books … ON CONFLICT DO
                 -- NOTHING, then UPDATE; whether the insert wrote a row says it is the first one, so a
                 -- retried or concurrent tap never announces twice
                 -- The Shelf's Rating summaries and Recommended view (010) group by the key's
                 -- (chat_id, book_id) prefix; no extra index
club_books      (chat_id, book_id, set_by, set_at, closed_at NULL)
                 -- partial UNIQUE (chat_id) WHERE closed_at IS NULL  → one active club book
```

Writes are idempotent (`INSERT … ON CONFLICT`) because Telegram retries undelivered updates.
Every new club-owned table must also be added to `D1ClubMigration` (supergroup upgrade).

## Telegram adapter conventions

- The bot is built per request in `worker.ts`; `botInfo` comes from the `BOT_INFO` secret, so
  grammY never calls `getMe`.
- `callback_data` carries ids only (≤ 64 bytes): `rm:<bookId>` removes a book,
  `rmp:<ownerId>:<page>` pages the owner's removal list; on the Shelf, `sh:a:<page>` shows a page
  of all the club's Books, `sh:m:<memberId>:<page>` a page of one Member's, `sh:me` the
  tapper's ("My books"), `sh:r:<page>` a page of the Reading now view, `sh:h:<page>` of History and `sh:s:<page>` of Recommended (010). Reading status: `rd:<s>:<bookId>` sets status `<s>` (`w`ant, `r`eading,
  `f`inished, `a`bandoned) for the tapper, `rdp:<s>:<page>` pages that keyboard, and
  `rdc:<bookId>` clears the tapper's status. `ba:x` cancels the tapper's add-book dialog (no ids).
  Recommendations (008): `rc:<bookId>` opens the star picker, `rcp:<page>` pages the Book keyboard,
  `rcs:<bookId>:<n>` recommends with `n` stars (1–5) for the tapper, and `rcw:<memberId>:<bookId>`
  withdraws that Member's Recommendation, only when the tapper is that Member (with the Book alone,
  another Member's tap would withdraw their own).
  The club always comes from the chat.
- Edits that change nothing (Telegram's "message is not modified", e.g. a Shelf button tapped
  twice) are treated as done, for public and ephemeral messages alike.
- **Ephemeral commands (003, 006, 007):** every command, `book_add` included, is registered with
  `is_ephemeral`. An ephemeral command arrives as a normal `message` update (no new
  `allowed_updates` entry) carrying `ephemeral_message_id` (its `message_id` is 0). The adapter's
  shared helpers handle both paths: `replyToCommand` answers with `sendMessage` +
  `reply_parameters.ephemeral_message_id` + `ephemeral_message_parameters.receiver_user_id` (the
  sender) when the id is set; `editTappedText` / `editTappedKeyboard` edit a tapped ephemeral
  message (`callback_query.message.ephemeral_message_id` set) with `editEphemeralMessageText` /
  `editEphemeralMessageReplyMarkup` (the chat, the tapper as receiver, the ephemeral id) — never
  by `message_id`. A status tap on a private keyboard posts its public confirmation with a plain
  `sendMessage` to the chat (no reply to the ephemeral message, which would have to be ephemeral
  itself) and leaves the keyboard untouched. A Book announcement is posted the same way (007), and
  the "Title — Author" request replies to that announcement, since a private command has no
  `message_id` to reply to.
- **Answers to the add-book prompt (007 US-003):** a bare ephemeral `/book_add` opens a dialog
  (`add_book_dialogs`) and answers with a private prompt. A text message carrying
  `ephemeral_message_id`, from a Member with an open dialog in the Club, is taken as the answer:
  it is matched to that dialog, never to `reply_to_message`, which Telegram may omit for replies to
  ephemeral messages. The handler sits after the commands and mentions and before the "replies to
  the bot" handler; an ephemeral text no handler takes is logged by structure only (never its text).
- **Ephemeral replies to callback queries (006 US-003):** the "Clear my status" confirmation is a
  `sendMessage` with `ephemeral_message_parameters.callback_query_id` and no `receiver_user_id`,
  shown only to the tapper; it works on public messages, then the callback query is answered. The
  Withdraw confirmation (008) and a changed Rating tapped on a public star picker use the same reply.
- **Recommendations (008):** the Book keyboard and star picker are one ephemeral message: picking a
  Book edits it into the picker, and saving edits it into the private confirmation (so it can't be
  tapped again). A first Recommendation is announced with a plain `sendMessage` to the chat, like a
  status confirmation, carrying the Withdraw button.
- Telegram accepts ephemeral replies only within 15 seconds of the command or tap, so they are
  sent in the request path (the gate and a few D1 reads), never via `ctx.waitUntil`. Fallback: a
  command without `ephemeral_message_id` (e.g. from a client that doesn't send ephemeral commands), mentions, and taps on public
  messages get the public behaviour. Ephemeral delivery is not guaranteed and has no automated test
  against real Telegram: smoke-test on current clients after each release that touches it.
- Replies to the bot's own messages and mentions are the only plain messages the bot sees
  (privacy mode on). Mentions are parsed from message entities (`mention`, `text_mention`).
- `my_chat_member` reports the bot's own membership: a change from out of the group to in it is
  an addition (`from` is the adder); a change to `left`/`kicked` is a removal. A promotion while
  already in the group is neither. `allowed_updates` is `message`, `callback_query`, `my_chat_member`.
- Supergroup upgrades are handled from either side (`migrate_to_chat_id` in the old group,
  `migrate_from_chat_id` in the new one); `MigrateClub` is idempotent, so the second is a no-op.
- **Club access gate (004):** the migration and `my_chat_member` handlers are registered first.
  After them, one middleware on `message:text` and `callback_query` in groups runs
  `CheckClubAuthorization` before any `/book_*` command, mention, reply or button handler. When
  the group isn't authorized, it answers the callback query (if any), posts `PRIVATE_BOT_NOTICE`
  and calls `leaveChat`. A non-operator addition (`AuthorizeClub` → `not_operator`) is refused the
  same way. These refusal calls are best effort: failures are logged with `console.warn` and
  never fail the update, so Telegram doesn't retry it. Service messages without a handler (for
  example `new_chat_members`) skip the gate, so they can't race a Bot operator's addition.

## Testing

`npm test` runs two Vitest projects:

- **unit** (Node): domain, use cases with in-memory doubles (`test/support/in-memory.ts`), the
  Telegram adapter through `bot.handleUpdate` with Bot API calls recorded by an API transformer
  (`test/support/telegram.ts`), the setup script and the lint rule.
- **workers** (`@cloudflare/vitest-plugin`, workerd): D1 adapters against migrated D1, the metadata
  adapter (`HTMLRewriter`), and Worker-level tests that send real webhook requests through
  `src/worker.ts` with `fetch` stubbed for the Telegram API and the fetched pages.

There is no end-to-end suite against real Telegram.

## Security constraints

- **Webhook authenticity:** `setWebhook` with `secret_token`; reject requests without the matching header.
- **Club isolation:** `ClubId` comes only from `ctx.chat.id`; `callback_data` payloads are
  validated against the current club.
- **Club access (004):** a group is authorized only by a Bot operator adding the bot
  (`my_chat_member.from`, matched by user id). Bot operators come from the `BOT_OPERATORS`
  setting; a missing or malformed value means nobody (fail closed). Every group interaction
  passes the authorization gate before any use case runs, so a group that isn't authorized
  stores no data: it gets the notice and the bot leaves. The notice never names the Bot operators.
- **Outbound fetch (SSRF and abuse):** `https` only; reject IP literals, `localhost`,
  single-label and `.local`/`.localhost`/`.internal`/`.home.arpa` hosts, credentials and
  non-standard ports; ~5 s timeout; at most 3 redirects, each revalidated; ~1 MB read cap;
  `text/html` or JSON only.
- **Untrusted content:** extracted metadata and user text are length-capped and HTML-escaped on render.
- **SQL:** prepared statements with `.bind()` only.
- **Secrets:** `BOT_TOKEN`, `WEBHOOK_SECRET` (and the non-sensitive `BOT_INFO` and
  `BOT_OPERATORS`) via `wrangler secret put`; `.dev.vars` locally, git-ignored. Releases
  (`npm run release`) run only on the maintainer's machine, because the repository is public and
  hosted CI logs would be too; they read the token and webhook secret from the git-ignored
  `.release.vars` and redact both from their output.
- **Callbacks:** removal is re-checked in the use case (book in this club, tapper is the adder);
  Reading status and Recommendation buttons only act for the tapper, on a book found in this club;
  Withdraw also requires the tapper to be the recommender the button names. A button's ids alone
  grant nothing.

## Platform limits (Workers Free)

- 100k requests/day; 10 ms CPU per invocation (I/O wait excluded); 50 subrequests per invocation.
- D1: 5 GB per account, 500 MB per database; daily row read/write limits. Since 2026-09-01,
  queries **fail** once the daily limit is hit (reset 00:00 UTC). Upgrade path: Workers Paid.
- Supergroup migration changes `chat_id` (`migrate_to_chat_id`); the Telegram adapter must
  move the club's data to the new id.

## Architecture decisions

- [0001. Host on Cloudflare Workers with D1](adr/0001-host-on-cloudflare-workers-with-d1.md)
- [0002. Use hexagonal architecture](adr/0002-use-hexagonal-architecture.md)
- [0003. Add books by mandatory link](adr/0003-add-books-by-mandatory-link.md)
- [0004. Isolate all data per club](adr/0004-isolate-data-per-club.md)
