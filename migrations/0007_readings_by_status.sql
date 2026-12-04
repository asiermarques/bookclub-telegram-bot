-- The Shelf's Reading views (requisites 003): a Club's Readings with some statuses, grouped by
-- status and Book, most recently updated first. Covers those queries without reading the table.
CREATE INDEX readings_by_status ON readings (chat_id, status, book_id, updated_at);
