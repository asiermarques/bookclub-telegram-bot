-- The bot's "reply with Title — Author" prompt for a Book whose link couldn't be read (FR-005).
-- Holds the prompt's Telegram message id, unique within the Club's chat.
ALTER TABLE books ADD COLUMN details_request_id INTEGER;
CREATE UNIQUE INDEX books_details_request ON books (chat_id, details_request_id) WHERE details_request_id IS NOT NULL;
