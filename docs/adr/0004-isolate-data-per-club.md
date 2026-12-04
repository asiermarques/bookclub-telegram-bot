---
title: Isolate all data per club (group chat)
status: Accepted
date: 2026-12-02
tags: [security, data-model]
---

# 0004. Isolate all data per club (group chat)

## Context and problem statement

Each Telegram group the bot is in is a **club**. The same user can belong to several clubs.
We need to decide what data is shared across clubs: a global book catalog, a personal
private-chat view with readings from every club, etc. The decision is that **each club is
independent** and **there is no private-chat view**.

## Decision drivers

- **Security / privacy:** what someone reads in one club must not leak to another club or to
  people who do not share that group.
- **Maintainability:** a single isolation boundary (the club) that is easy to check in review and tests.
- **Data model:** simplicity versus deduplicating metadata across clubs.

## Considered options

1. **Everything scoped per club** — books, readings, recommendations and club book are owned by the club.
2. **Global book catalog + per-club social data** — no duplicated metadata, but a table shared across clubs.
3. **Per club + personal private-chat view (`/mybooks`)** — more useful for members, but crosses club data.

## Decision outcome

Chosen option: **"Everything scoped per club"**, because it eliminates cross-club leaks by
design and is the simplest model; duplicated metadata across clubs is irrelevant at this scale.

Rules:

- Every business table has `chat_id` in its key (`books`, `readings`, `recommendations`,
  `club_books`). Unique keys always include `chat_id`
  (e.g. `UNIQUE(chat_id, canonical_url)`, `PRIMARY KEY(chat_id, user_id, book_id)`).
- Every repository port takes a required `ClubId`; no read or write operation exists without a club.
- `ClubId` comes **only** from `ctx.chat.id` in the Telegram adapter, never from command
  arguments or `callback_data` (button payloads are also validated against the current club).
- In private chats the bot exposes no data; it only explains how to add it to a group.
- User identity (Telegram `user_id`, display name) may be global, but is never used to query across clubs.

### Consequences

- **Good:** isolation is verifiable with one test per repository ("club A data is not visible
  from club B"); the model is simple; deleting a club means deleting by `chat_id`.
- **Trade-offs:** the same book is stored once per club that adds it; no personal cross-club
  view; adding one later requires an ADR superseding this one.
- **Follow-ups:**
  - When a group is upgraded to a supergroup, Telegram changes its `chat_id`
    (`migrate_to_chat_id`): the adapter must migrate the club's data to the new id.
  - Define the retention policy when the bot leaves a group (`my_chat_member`): delete or keep.

## Links

- [0001. Host on Cloudflare Workers with D1](0001-host-on-cloudflare-workers-with-d1.md)
- [0002. Use hexagonal architecture](0002-use-hexagonal-architecture.md)
- [0003. Add books by mandatory link](0003-add-books-by-mandatory-link.md)
