---
title: Use hexagonal architecture (ports and adapters)
status: Accepted
date: 2026-12-02
tags: [maintainability, pattern]
---

# 0002. Use hexagonal architecture (ports and adapters)

## Context and problem statement

The bot runs on Cloudflare Workers + D1 ([0001](0001-host-on-cloudflare-workers-with-d1.md)),
receives commands from Telegram through grammY, and fetches book metadata from external links
([0003](0003-add-books-by-mandatory-link.md)). All three are infrastructure dependencies that
may change (another host, another database, another metadata source, even an interface other
than Telegram). Isolating infrastructure from the domain was an explicit requirement.

## Decision drivers

- **Maintainability:** club rules (reading statuses, a single active club book,
  recommendations) must be testable without Telegram, D1 or the network.
- **Cost / portability:** if the free tier stops being enough, changing host or database
  should mean writing new adapters, not rewriting logic.
- **Security:** input validation (commands, URLs) happens at a well-defined boundary.
- **Team size:** the structure must not add more ceremony than it pays back.

## Considered options

1. **Hexagonal (ports and adapters)** — domain and use cases in plain TypeScript; Telegram,
   D1 and HTTP as adapters.
2. **grammY handlers with direct SQL** — fastest to write; logic lives inside handlers.
3. **Classic layers (controller/service/repository)** — some separation, but no dependency
   rule protecting the domain.

## Decision outcome

Chosen option: **"Hexagonal (ports and adapters)"**, because it is the only option that
structurally prevents grammY, D1 or `fetch` from leaking into business rules, and lets use
cases be tested with in-memory adapters.

Proposed layout:

```
src/
  domain/               # entities and value objects; no external dependencies
  application/          # use cases + the ports they need
    ports/              # e.g. BookRepository, ReadingRepository, BookMetadataExtractor, Clock
  adapters/
    inbound/telegram/   # grammY: /book_* parsing, inline keyboards, reply rendering
    outbound/d1/        # repository implementations on D1
    outbound/metadata/  # URL metadata extraction (JSON-LD, OpenGraph, Open Library)
  worker.ts             # composition root: builds adapters and use cases per request
```

Rules:

- `domain/` and `application/` **do not import** `grammy` or `@cloudflare/workers-types`
  and do not call `fetch`. Enforced by lint (`no-restricted-imports` or dependency-cruiser).
- Ports are shaped by use-case needs, not generic CRUD repositories.
- Dependencies are wired by hand in `worker.ts`; no DI container.

### Consequences

- **Good:** use cases testable with in-memory doubles (fast, no Miniflare); changing host or
  database is confined to `adapters/`; the Telegram adapter only translates, so another
  interface (web, another chat app) could be added without touching the domain.
- **Trade-offs:** more files and domain↔persistence mapping than direct handlers; risk of
  over-engineering a small bot, mitigated by "ports by need" and no DI container.
- **Follow-ups:** set up the dependency lint rule in the first commit; test D1 adapters with
  `@cloudflare/vitest-pool-workers` (integration) and the domain with plain unit tests;
  document the structure in `docs/ARCHITECTURE.md`.

## Links

- [0001. Host on Cloudflare Workers with D1](0001-host-on-cloudflare-workers-with-d1.md)
- [0003. Add books by mandatory link](0003-add-books-by-mandatory-link.md)
- [0004. Isolate all data per club](0004-isolate-data-per-club.md)
