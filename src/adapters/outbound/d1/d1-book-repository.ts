import type { BookRepository, NewBook } from "../../../application/ports/book-repository.ts";
import type { BookMetadata } from "../../../domain/book-metadata.ts";
import type { Book, BookId, MetadataStatus } from "../../../domain/book.ts";
import type { ClubId, MemberId } from "../../../domain/club.ts";
import { BOOK_COLUMNS, type BookRow, toBook } from "./book-row.ts";

export class D1BookRepository implements BookRepository {
  constructor(private readonly db: D1Database) {}

  async addIfAbsent(book: NewBook): Promise<{ book: Book; created: boolean }> {
    // Idempotent insert: Telegram retries updates, so a duplicate link is a no-op (ADR 0001).
    const [inserted, selected] = await this.db.batch<BookRow>([
      this.db
        .prepare(
          `INSERT INTO books (chat_id, id, canonical_url, added_by, added_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (chat_id, canonical_url) DO NOTHING`,
        )
        .bind(book.clubId, book.id, book.canonicalUrl, book.addedBy, book.addedAt.toISOString()),
      this.db
        .prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND canonical_url = ?`)
        .bind(book.clubId, book.canonicalUrl),
    ]);
    const row = selected?.results[0];
    if (!row) throw new Error(`Book ${book.canonicalUrl} missing right after insert in club ${book.clubId}`);
    return { book: toBook(row), created: (inserted?.meta.changes ?? 0) > 0 };
  }

  async findById(clubId: ClubId, bookId: BookId): Promise<Book | null> {
    const row = await this.db
      .prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND id = ?`)
      .bind(clubId, bookId)
      .first<BookRow>();
    return row ? toBook(row) : null;
  }

  async findByIsbn(clubId: ClubId, isbn: string): Promise<Book | null> {
    const row = await this.db
      .prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND isbn = ?`)
      .bind(clubId, isbn)
      .first<BookRow>();
    return row ? toBook(row) : null;
  }

  async countBooks(clubId: ClubId, addedBy?: MemberId): Promise<number> {
    const statement =
      addedBy === undefined
        ? this.db.prepare("SELECT COUNT(*) AS total FROM books WHERE chat_id = ?").bind(clubId)
        : this.db.prepare("SELECT COUNT(*) AS total FROM books WHERE chat_id = ? AND added_by = ?").bind(clubId, addedBy);
    const row = await statement.first<{ total: number }>();
    return row?.total ?? 0;
  }

  async listNewestFirst(
    clubId: ClubId,
    { offset, limit, addedBy }: { offset: number; limit: number; addedBy?: MemberId | undefined },
  ): Promise<Book[]> {
    const order = "ORDER BY added_at DESC, id DESC LIMIT ? OFFSET ?";
    const statement =
      addedBy === undefined
        ? this.db.prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? ${order}`).bind(clubId, limit, offset)
        : this.db.prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND added_by = ? ${order}`).bind(clubId, addedBy, limit, offset);
    const { results } = await statement.all<BookRow>();
    return results.map(toBook);
  }

  async listAddedBy(clubId: ClubId, memberId: MemberId): Promise<Book[]> {
    const { results } = await this.db
      .prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND added_by = ? ORDER BY added_at, id`)
      .bind(clubId, memberId)
      .all<BookRow>();
    return results.map(toBook);
  }

  async saveMetadata(clubId: ClubId, bookId: BookId, metadata: BookMetadata, status: MetadataStatus): Promise<Book | null> {
    const row = await this.db
      .prepare(
        `UPDATE books SET title = ?, author = ?, cover_url = ?, isbn = ?, metadata_status = ?
         WHERE chat_id = ? AND id = ? RETURNING ${BOOK_COLUMNS}`,
      )
      .bind(metadata.title, metadata.author, metadata.coverUrl, metadata.isbn, status, clubId, bookId)
      .first<BookRow>();
    return row ? toBook(row) : null;
  }

  async linkDetailsRequest(clubId: ClubId, bookId: BookId, requestId: number): Promise<void> {
    await this.db
      .prepare("UPDATE books SET details_request_id = ? WHERE chat_id = ? AND id = ?")
      .bind(requestId, clubId, bookId)
      .run();
  }

  async findByDetailsRequest(clubId: ClubId, requestId: number): Promise<Book | null> {
    const row = await this.db
      .prepare(`SELECT ${BOOK_COLUMNS} FROM books WHERE chat_id = ? AND details_request_id = ?`)
      .bind(clubId, requestId)
      .first<BookRow>();
    return row ? toBook(row) : null;
  }

  async remove(clubId: ClubId, bookId: BookId): Promise<boolean> {
    // One batch = one transaction: the Book never goes without its Readings and Recommendations, or
    // the reverse (001 BR-005, 008 BR-005).
    const [, , removed] = await this.db.batch([
      this.db.prepare("DELETE FROM readings WHERE chat_id = ? AND book_id = ?").bind(clubId, bookId),
      this.db.prepare("DELETE FROM recommendations WHERE chat_id = ? AND book_id = ?").bind(clubId, bookId),
      this.db.prepare("DELETE FROM books WHERE chat_id = ? AND id = ?").bind(clubId, bookId),
    ]);
    return (removed?.meta.changes ?? 0) > 0;
  }
}
