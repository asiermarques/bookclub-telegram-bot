-- Two links to the same edition are one Book within a Club (FR-006, ADR 0003).
CREATE UNIQUE INDEX books_unique_isbn ON books (chat_id, isbn) WHERE isbn IS NOT NULL;
