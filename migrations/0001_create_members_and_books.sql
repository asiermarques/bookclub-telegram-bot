-- Members: identity only (ADR 0004); never queried across Clubs.
CREATE TABLE members (
  user_id      INTEGER PRIMARY KEY,
  display_name TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);

-- Books belong to exactly one Club (chat_id); every key includes chat_id (ADR 0004).
CREATE TABLE books (
  chat_id         INTEGER NOT NULL,
  id              TEXT    NOT NULL,
  canonical_url   TEXT    NOT NULL,
  isbn            TEXT,
  title           TEXT,
  author          TEXT,
  cover_url       TEXT,
  metadata_status TEXT    NOT NULL DEFAULT 'pending'
                  CHECK (metadata_status IN ('pending', 'extracted', 'manual', 'failed')),
  added_by        INTEGER NOT NULL,
  added_at        TEXT    NOT NULL,
  PRIMARY KEY (chat_id, id),
  UNIQUE (chat_id, canonical_url)
);

CREATE INDEX books_by_adder ON books (chat_id, added_by);
