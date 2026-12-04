---
title: Add books by mandatory link with metadata extraction
status: Accepted
date: 2026-12-02
tags: [integration, security, data-model]
---

# 0003. Add books by mandatory link with metadata extraction

## Context and problem statement

Club members add books with `/book_add`. We need to identify each book in a way that avoids
duplicates and typos ("The Name of the Wnid") and yields useful data (title, author, cover)
without making members type it. The decision is that **the link is mandatory**:
`/book_add <url>`.

## Decision drivers

- **Data model:** the canonical link gives a stable identity to avoid duplicates within a club.
- **Maintainability:** extraction must be a replaceable adapter (see [0002](0002-use-hexagonal-architecture.md)).
- **Security:** the bot will fetch user-supplied URLs (SSRF risk, huge or slow responses,
  malicious content in metadata).
- **Cost / platform:** Workers Free allows 50 subrequests and 10 ms CPU per invocation
  ([0001](0001-host-on-cloudflare-workers-with-d1.md)).

## Considered options

1. **Mandatory link + metadata extraction with manual fallback** — the link is the identity;
   data comes from the link or, failing that, from the member.
2. **Optional link, free text allowed** — more flexible, but duplicates and poor data.
3. **Open Library text search** — clean data, but requires picking among results and misses
   poorly catalogued Spanish editions.

## Decision outcome

Chosen option: **"Mandatory link + metadata extraction with manual fallback"**, because it
gives each book a stable identity within the club and reasonable data without manual typing,
while keeping extraction behind a swappable adapter.

Extraction strategy (port `BookMetadataExtractor`, adapter in `adapters/outbound/metadata/`):

1. Normalize the URL (`https` only, strip tracking parameters such as `utm_*`, `ref`) to get
   the **canonical URL**.
2. If the URL or page contains an ISBN → query the Open Library API by ISBN.
3. Otherwise → fetch the HTML and read JSON-LD `schema.org/Book`, falling back to OpenGraph
   (`og:title`, `og:image`, `books:author`/`books:isbn`), streaming with `HTMLRewriter`.
4. If everything fails (e.g. Amazon or Goodreads block bots) → save the link anyway and ask
   the member for title and author via `force_reply`.

Mandatory guards in the adapter:

- `https:` only; reject IP literals, `localhost` and non-standard ports.
- Timeout (~5 s with `AbortSignal.timeout`), at most 3 redirects (revalidating each target),
  read capped at ~1 MB; `text/html` or JSON only.
- Cap the length of extracted fields and **always escape** them when rendering in Telegram
  (`parse_mode: HTML`), since they are untrusted content.
- Extraction runs in `ctx.waitUntil()`: the bot replies immediately ("Fetching details…") and
  edits the message when done, so the webhook neither times out nor triggers retries.

### Consequences

- **Good:** no duplicates within a club (`UNIQUE(chat_id, canonical_url)` and ISBN when
  available); useful data without typing; the fallback keeps bot-blocking sites from
  preventing a book from being added.
- **Trade-offs:** adding a book always requires finding a link first; third-party extraction
  is brittle and quality varies by site; two different links to the same book (Amazon and
  another store) count as separate books unless their ISBN matches.
- **Follow-ups:** decide whether to maintain site-specific extractors for known domains; log
  failed extractions per domain to prioritize improvements; consider a duplicate-merge option later.

## Links

- [0001. Host on Cloudflare Workers with D1](0001-host-on-cloudflare-workers-with-d1.md)
- [0002. Use hexagonal architecture](0002-use-hexagonal-architecture.md)
- [0004. Isolate all data per club](0004-isolate-data-per-club.md)
- Open Library API: https://openlibrary.org/developers/api
