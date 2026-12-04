-- The Shelf lists a Club's Books, or those one Member added, most recently added first,
-- one page at a time (requisites 005).
CREATE INDEX books_newest_first ON books (chat_id, added_at DESC, id DESC);

-- Replaces books_by_adder: also serves /book_remove's list (oldest first) by reading it backwards.
DROP INDEX books_by_adder;
CREATE INDEX books_by_adder_newest_first ON books (chat_id, added_by, added_at DESC, id DESC);
