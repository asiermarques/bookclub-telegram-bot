import type { BookMetadataExtractor } from "../../src/application/ports/book-metadata-extractor.ts";
import type { ClubAuthorizations } from "../../src/application/ports/club-authorizations.ts";
import type { ClubMigration } from "../../src/application/ports/club-migration.ts";
import type { BookRepository, NewBook } from "../../src/application/ports/book-repository.ts";
import type { MemberDirectory } from "../../src/application/ports/member-directory.ts";
import type { Clock, IdGenerator } from "../../src/application/ports/system.ts";
import type { RawBookMetadata } from "../../src/domain/book-metadata.ts";
import type { BookMetadata } from "../../src/domain/book-metadata.ts";
import type { Book, BookId, MetadataStatus } from "../../src/domain/book.ts";
import type { ClubId, Member, MemberId } from "../../src/domain/club.ts";

export class InMemoryBookRepository implements BookRepository, ClubMigration {
  books: Book[] = [];

  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    const taken = new Set(this.books.filter((b) => b.clubId === to).map((b) => b.canonicalUrl));
    this.books = this.books
      .filter((b) => b.clubId !== from || !taken.has(b.canonicalUrl))
      .map((b) => (b.clubId === from ? { ...b, clubId: to } : b));
  }

  async addIfAbsent(input: NewBook): Promise<{ book: Book; created: boolean }> {
    const existing = this.books.find((b) => b.clubId === input.clubId && b.canonicalUrl === input.canonicalUrl);
    if (existing) return { book: { ...existing }, created: false };
    const book: Book = {
      ...input,
      title: null,
      author: null,
      coverUrl: null,
      isbn: null,
      metadataStatus: "pending",
    };
    this.books.push(book);
    return { book: { ...book }, created: true };
  }

  async findById(clubId: ClubId, bookId: BookId): Promise<Book | null> {
    const book = this.books.find((b) => b.clubId === clubId && b.id === bookId);
    return book ? { ...book } : null;
  }

  async findByIsbn(clubId: ClubId, isbn: string): Promise<Book | null> {
    const book = this.books.find((b) => b.clubId === clubId && b.isbn === isbn);
    return book ? { ...book } : null;
  }

  async countBooks(clubId: ClubId, addedBy?: MemberId): Promise<number> {
    return this.books.filter((b) => b.clubId === clubId && (addedBy === undefined || b.addedBy === addedBy)).length;
  }

  async listNewestFirst(
    clubId: ClubId,
    { offset, limit, addedBy }: { offset: number; limit: number; addedBy?: MemberId | undefined },
  ): Promise<Book[]> {
    return this.books
      .filter((b) => b.clubId === clubId && (addedBy === undefined || b.addedBy === addedBy))
      .sort((a, b) => b.addedAt.getTime() - a.addedAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .slice(offset, offset + limit)
      .map((b) => ({ ...b }));
  }

  async listAddedBy(clubId: ClubId, memberId: MemberId): Promise<Book[]> {
    return this.books.filter((b) => b.clubId === clubId && b.addedBy === memberId).map((b) => ({ ...b }));
  }

  async saveMetadata(clubId: ClubId, bookId: BookId, metadata: BookMetadata, status: MetadataStatus): Promise<Book | null> {
    const book = this.books.find((b) => b.clubId === clubId && b.id === bookId);
    if (!book) return null;
    if (metadata.isbn !== null && this.books.some((b) => b !== book && b.clubId === clubId && b.isbn === metadata.isbn)) {
      throw new Error("UNIQUE constraint failed: books.chat_id, books.isbn");
    }
    Object.assign(book, metadata, { metadataStatus: status });
    return { ...book };
  }

  readonly detailsRequests = new Map<string, BookId>();

  async linkDetailsRequest(clubId: ClubId, bookId: BookId, requestId: number): Promise<void> {
    this.detailsRequests.set(`${clubId}:${requestId}`, bookId);
  }

  async findByDetailsRequest(clubId: ClubId, requestId: number): Promise<Book | null> {
    const bookId = this.detailsRequests.get(`${clubId}:${requestId}`);
    return bookId === undefined ? null : this.findById(clubId, bookId);
  }

  async remove(clubId: ClubId, bookId: BookId): Promise<boolean> {
    const before = this.books.length;
    this.books = this.books.filter((b) => !(b.clubId === clubId && b.id === bookId));
    return this.books.length < before;
  }
}

export class InMemoryClubAuthorizations implements ClubAuthorizations, ClubMigration {
  readonly byClub = new Map<ClubId, { by: MemberId; at: Date }>();

  async grant(clubId: ClubId, by: MemberId, at: Date): Promise<void> {
    if (!this.byClub.has(clubId)) this.byClub.set(clubId, { by, at });
  }

  async revoke(clubId: ClubId): Promise<void> {
    this.byClub.delete(clubId);
  }

  async isAuthorized(clubId: ClubId): Promise<boolean> {
    return this.byClub.has(clubId);
  }

  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    const authorization = this.byClub.get(from);
    if (authorization === undefined) return;
    this.byClub.delete(from);
    if (!this.byClub.has(to)) this.byClub.set(to, authorization);
  }
}

export class InMemoryMemberDirectory implements MemberDirectory {
  readonly members = new Map<number, Member>();

  async record(member: Member): Promise<void> {
    this.members.set(member.id, member);
  }

  async displayNameOf(memberId: MemberId): Promise<string | null> {
    return this.members.get(memberId)?.displayName ?? null;
  }
}

export const fixedClock = (iso = "2026-12-02T10:00:00Z"): Clock => ({ now: () => new Date(iso) });

export function sequentialIds(prefix = "book"): IdGenerator {
  let next = 1;
  return { newId: () => `${prefix}-${next++}` };
}

export class FakeMetadataExtractor implements BookMetadataExtractor {
  readonly pages = new Map<string, RawBookMetadata>();
  private gate: Promise<void> | null = null;
  private release: (() => void) | null = null;

  /** Simulates a slow site: extraction waits until resume(). */
  pause(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }

  resume(): void {
    this.release?.();
    this.gate = null;
  }

  async extract(canonicalUrl: string): Promise<RawBookMetadata | null> {
    if (this.gate) await this.gate;
    return this.pages.get(canonicalUrl) ?? null;
  }
}
