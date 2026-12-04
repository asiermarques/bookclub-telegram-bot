-- Readings (requisites 002): a Member's Reading status on a Book of a Club. At most one per
-- Member and Book (BR-001); every key includes chat_id (ADR 0004). Removing a Book removes its
-- Readings (001 BR-005), done by the Book repository in the same batch.
CREATE TABLE readings (
  chat_id    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,   -- the Member's Telegram user id
  book_id    TEXT    NOT NULL,   -- books.id in the same chat_id
  status     TEXT    NOT NULL CHECK (status IN ('want_to_read', 'reading', 'finished', 'abandoned')),
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, user_id, book_id)
);

-- A Book's Readings: removing the Book, and who is reading what on the Shelf (003).
CREATE INDEX readings_by_book ON readings (chat_id, book_id);
