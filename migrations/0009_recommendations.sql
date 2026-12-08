-- Recommendations (requisites 008): a Member recommends a Book of a Club with a Rating of 1 to 5
-- stars. At most one per Member and Book (BR-001); every key includes chat_id (ADR 0004). Removing
-- a Book removes its Recommendations (BR-005), done by the Book repository in the same batch; the
-- primary key's (chat_id, book_id) prefix serves that delete.
CREATE TABLE recommendations (
  chat_id    INTEGER NOT NULL,
  book_id    TEXT    NOT NULL,   -- books.id in the same chat_id
  user_id    INTEGER NOT NULL,   -- the recommending Member's Telegram user id
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, book_id, user_id)
);
