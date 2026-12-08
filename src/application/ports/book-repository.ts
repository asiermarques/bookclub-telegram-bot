import type { BookMetadata } from "../../domain/book-metadata.ts";
import type { Book, BookId, MetadataStatus } from "../../domain/book.ts";
import type { ClubId, MemberId } from "../../domain/club.ts";

export interface NewBook {
  clubId: ClubId;
  id: BookId;
  canonicalUrl: string;
  addedBy: MemberId;
  addedAt: Date;
}

/** Books of a Club. Every operation is scoped by a ClubId (ADR 0004). */
export interface BookRepository {
  /**
   * Stores the Book unless the Club already has one with the same canonical URL (idempotent).
   * Returns the stored Book and whether it was created by this call.
   */
  addIfAbsent(book: NewBook): Promise<{ book: Book; created: boolean }>;

  findById(clubId: ClubId, bookId: BookId): Promise<Book | null>;

  findByIsbn(clubId: ClubId, isbn: string): Promise<Book | null>;

  /** How many Books the Club has, or how many of them `addedBy` added. */
  countBooks(clubId: ClubId, addedBy?: MemberId): Promise<number>;

  /**
   * A slice of the Club's Books (only those `addedBy` added, when given), most recently added
   * first; ties are broken by id, so pages are stable.
   */
  listNewestFirst(clubId: ClubId, range: { offset: number; limit: number; addedBy?: MemberId | undefined }): Promise<Book[]>;

  /** The Books a Member added in the Club, oldest first. */
  listAddedBy(clubId: ClubId, memberId: MemberId): Promise<Book[]>;

  /** Replaces the Book's metadata. Returns the updated Book, or null if it no longer exists. */
  saveMetadata(clubId: ClubId, bookId: BookId, metadata: BookMetadata, status: MetadataStatus): Promise<Book | null>;

  /**
   * Remembers that a request for the Book's title and author was sent (the bot's prompt message),
   * so a reply to it can be matched to the Book.
   */
  linkDetailsRequest(clubId: ClubId, bookId: BookId, requestId: number): Promise<void>;

  findByDetailsRequest(clubId: ClubId, requestId: number): Promise<Book | null>;

  /** Deletes the Book, its Readings and its Recommendations (001 BR-005, 008 BR-005). Returns false if it did not exist. */
  remove(clubId: ClubId, bookId: BookId): Promise<boolean>;
}
