-- Open add-book dialogs (requisites 007): a Member sent a bare /book_add and the bot is waiting
-- for the Book's link. At most one per Member and Club (FR-006); keyed by chat_id (ADR 0004).
-- Answering with a Book that gets added, or Cancel, deletes the row.
CREATE TABLE add_book_dialogs (
  chat_id   INTEGER NOT NULL,
  user_id   INTEGER NOT NULL,   -- the Member's Telegram user id
  opened_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
