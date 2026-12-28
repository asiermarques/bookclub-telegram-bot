import type { AddBookDialogs } from "../../src/application/ports/add-book-dialogs.ts";
import type { BookMetadataExtractor } from "../../src/application/ports/book-metadata-extractor.ts";
import type { ClubAuthorizations } from "../../src/application/ports/club-authorizations.ts";
import type { ClubMigration } from "../../src/application/ports/club-migration.ts";
import type { BookRepository, NewBook } from "../../src/application/ports/book-repository.ts";
import type { MemberDirectory } from "../../src/application/ports/member-directory.ts";
import type { BookReadings, ReadingRepository } from "../../src/application/ports/reading-repository.ts";
import type { BookRecommendations, RecommendationRepository } from "../../src/application/ports/recommendation-repository.ts";
import type { Clock, IdGenerator } from "../../src/application/ports/system.ts";
import type { RawBookMetadata } from "../../src/domain/book-metadata.ts";
import type { BookMetadata } from "../../src/domain/book-metadata.ts";
import type { Book, BookId, MetadataStatus } from "../../src/domain/book.ts";
import type { ClubId, Member, MemberId } from "../../src/domain/club.ts";
import type { Reading, ReadingStatus } from "../../src/domain/reading.ts";
import type { Rating, RatingSummary, Recommendation } from "../../src/domain/recommendation.ts";

export class InMemoryReadingRepository implements ReadingRepository, ClubMigration {
  readings: Reading[] = [];
  /** Whether the Club has the Book; set by the InMemoryBookRepository holding this Club's Books. */
  bookExists: (clubId: ClubId, bookId: BookId) => boolean = () => true;
  /** The Club's Book; set by the InMemoryBookRepository holding this Club's Books. */
  bookOf: (clubId: ClubId, bookId: BookId) => Book | null = () => null;

  /** `members`, when given, names the Members on the Shelf's Readings. */
  constructor(private readonly members?: InMemoryMemberDirectory) {}

  /** Readings of the Club with one of `statuses` whose Book exists, grouped by Book and status, in listing order. */
  private bookReadings(clubId: ClubId, statuses: readonly ReadingStatus[]): BookReadings[] {
    const groups = new Map<string, { book: Book; status: ReadingStatus; readings: Reading[] }>();
    for (const reading of this.readings) {
      const book = this.bookOf(clubId, reading.bookId);
      if (reading.clubId !== clubId || !statuses.includes(reading.status) || book === null) continue;
      const key = `${reading.status}:${reading.bookId}`;
      const group = groups.get(key) ?? { book, status: reading.status, readings: [] };
      group.readings.push(reading);
      groups.set(key, group);
    }
    const latest = (readings: Reading[]) => Math.max(...readings.map((r) => r.updatedAt.getTime()));
    return [...groups.values()]
      .sort(
        (a, b) =>
          statuses.indexOf(a.status) - statuses.indexOf(b.status) ||
          latest(b.readings) - latest(a.readings) ||
          (a.book.id < b.book.id ? 1 : a.book.id > b.book.id ? -1 : 0),
      )
      .map(({ book, status, readings }) => ({
        book,
        status,
        members: [...readings]
          .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime() || a.memberId - b.memberId)
          .map((r) => ({ id: r.memberId, displayName: this.members?.members.get(r.memberId)?.displayName ?? null })),
      }));
  }

  async countBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[]): Promise<number> {
    return this.bookReadings(clubId, statuses).length;
  }

  async listBookReadings(clubId: ClubId, statuses: readonly ReadingStatus[], { offset, limit }: { offset: number; limit: number }): Promise<BookReadings[]> {
    return this.bookReadings(clubId, statuses).slice(offset, offset + limit);
  }

  async setStatus(clubId: ClubId, memberId: MemberId, bookId: BookId, status: ReadingStatus, at: Date): Promise<boolean> {
    if (!this.bookExists(clubId, bookId)) return false;
    const existing = this.readings.find((r) => r.clubId === clubId && r.memberId === memberId && r.bookId === bookId);
    if (existing) Object.assign(existing, { status, updatedAt: at });
    else this.readings.push({ clubId, memberId, bookId, status, updatedAt: at });
    return true;
  }

  async clearStatus(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean> {
    const before = this.readings.length;
    this.readings = this.readings.filter((r) => !(r.clubId === clubId && r.memberId === memberId && r.bookId === bookId));
    return this.readings.length < before;
  }

  removeBook(clubId: ClubId, bookId: BookId): void {
    this.readings = this.readings.filter((r) => !(r.clubId === clubId && r.bookId === bookId));
  }

  /** Run after the Books moved: Readings of Books the new Club doesn't have are dropped. */
  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    this.readings = this.readings
      .filter((r) => r.clubId !== from || this.bookExists(to, r.bookId))
      .map((r) => (r.clubId === from ? { ...r, clubId: to } : r));
  }
}

export class InMemoryRecommendationRepository implements RecommendationRepository, ClubMigration {
  /** In the order they were first made (an update keeps its place), like `created_at` in D1. */
  recommendations: Recommendation[] = [];
  /** Whether the Club has the Book; set by the InMemoryBookRepository holding this Club's Books. */
  bookExists: (clubId: ClubId, bookId: BookId) => boolean = () => true;
  /** The Club's Book; set by the InMemoryBookRepository holding this Club's Books. */
  bookOf: (clubId: ClubId, bookId: BookId) => Book | null = () => null;

  /** `members`, when given, names the recommenders on the Shelf's Recommended view. */
  constructor(private readonly members?: InMemoryMemberDirectory) {}

  private summaryOf(recommendations: Recommendation[]): RatingSummary {
    return { average: recommendations.reduce((sum, r) => sum + r.rating, 0) / recommendations.length, count: recommendations.length };
  }

  /** The Club's recommended Books that exist, in listing order (010 FR-003). */
  private recommendedBooks(clubId: ClubId): BookRecommendations[] {
    const groups = new Map<BookId, { book: Book; recommendations: Recommendation[] }>();
    for (const recommendation of this.recommendations) {
      const book = this.bookOf(clubId, recommendation.bookId);
      if (recommendation.clubId !== clubId || book === null) continue;
      const group = groups.get(book.id) ?? { book, recommendations: [] };
      group.recommendations.push(recommendation);
      groups.set(book.id, group);
    }
    const latest = (recommendations: Recommendation[]) => Math.max(...recommendations.map((r) => r.updatedAt.getTime()));
    return [...groups.values()]
      .map(({ book, recommendations }) => ({ book, recommendations, rating: this.summaryOf(recommendations) }))
      .sort(
        (a, b) =>
          b.rating.average - a.rating.average ||
          b.rating.count - a.rating.count ||
          latest(b.recommendations) - latest(a.recommendations) ||
          (a.book.id < b.book.id ? 1 : a.book.id > b.book.id ? -1 : 0),
      )
      .map(({ book, recommendations, rating }) => ({
        book,
        rating,
        recommenders: recommendations.map((r) => ({
          id: r.memberId,
          displayName: this.members?.members.get(r.memberId)?.displayName ?? null,
          rating: r.rating,
        })),
      }));
  }

  async ratingsOf(clubId: ClubId, bookIds: readonly BookId[]): Promise<Map<BookId, RatingSummary>> {
    const ratings = new Map<BookId, RatingSummary>();
    for (const bookId of bookIds) {
      const recommendations = this.recommendations.filter((r) => r.clubId === clubId && r.bookId === bookId);
      if (recommendations.length > 0) ratings.set(bookId, this.summaryOf(recommendations));
    }
    return ratings;
  }

  async countRecommendedBooks(clubId: ClubId): Promise<number> {
    return this.recommendedBooks(clubId).length;
  }

  async listRecommendedBooks(clubId: ClubId, { offset, limit }: { offset: number; limit: number }): Promise<BookRecommendations[]> {
    return this.recommendedBooks(clubId).slice(offset, offset + limit);
  }

  private find(clubId: ClubId, memberId: MemberId, bookId: BookId): Recommendation | undefined {
    return this.recommendations.find((r) => r.clubId === clubId && r.memberId === memberId && r.bookId === bookId);
  }

  async recommend(clubId: ClubId, memberId: MemberId, bookId: BookId, rating: Rating, at: Date): Promise<"created" | "updated" | "book_not_found"> {
    if (!this.bookExists(clubId, bookId)) return "book_not_found";
    const existing = this.find(clubId, memberId, bookId);
    if (existing) {
      Object.assign(existing, { rating, updatedAt: at });
      return "updated";
    }
    this.recommendations.push({ clubId, bookId, memberId, rating, updatedAt: at });
    return "created";
  }

  async withdraw(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean> {
    const before = this.recommendations.length;
    this.recommendations = this.recommendations.filter((r) => !(r.clubId === clubId && r.memberId === memberId && r.bookId === bookId));
    return this.recommendations.length < before;
  }

  removeBook(clubId: ClubId, bookId: BookId): void {
    this.recommendations = this.recommendations.filter((r) => !(r.clubId === clubId && r.bookId === bookId));
  }

  /** Run after the Books moved: Recommendations of Books the new Club doesn't have are dropped. */
  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    this.recommendations = this.recommendations
      .filter((r) => r.clubId !== from || this.bookExists(to, r.bookId))
      .map((r) => (r.clubId === from ? { ...r, clubId: to } : r));
  }
}

export class InMemoryBookRepository implements BookRepository, ClubMigration {
  books: Book[] = [];

  /**
   * `readings` and `recommendations`, when given, hold the Readings and Recommendations of these
   * Books: removed with their Book.
   */
  constructor(
    private readonly readings?: InMemoryReadingRepository,
    private readonly recommendations?: InMemoryRecommendationRepository,
  ) {
    const bookExists = (clubId: ClubId, bookId: BookId) => this.books.some((b) => b.clubId === clubId && b.id === bookId);
    const bookOf = (clubId: ClubId, bookId: BookId) => {
      const book = this.books.find((b) => b.clubId === clubId && b.id === bookId);
      return book ? { ...book } : null;
    };
    if (readings) {
      readings.bookExists = bookExists;
      readings.bookOf = bookOf;
    }
    if (recommendations) {
      recommendations.bookExists = bookExists;
      recommendations.bookOf = bookOf;
    }
  }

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
    this.readings?.removeBook(clubId, bookId);
    this.recommendations?.removeBook(clubId, bookId);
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

/** Open add-book dialogs, keyed by "clubId:memberId". */
export class InMemoryAddBookDialogs implements AddBookDialogs, ClubMigration {
  readonly byKey = new Map<string, Date>();

  private static key(clubId: ClubId, memberId: MemberId): string {
    return `${clubId}:${memberId}`;
  }

  async open(clubId: ClubId, memberId: MemberId, openedAt: Date): Promise<void> {
    this.byKey.set(InMemoryAddBookDialogs.key(clubId, memberId), openedAt);
  }

  async isOpen(clubId: ClubId, memberId: MemberId): Promise<boolean> {
    return this.byKey.has(InMemoryAddBookDialogs.key(clubId, memberId));
  }

  async close(clubId: ClubId, memberId: MemberId): Promise<void> {
    this.byKey.delete(InMemoryAddBookDialogs.key(clubId, memberId));
  }

  async moveClub(from: ClubId, to: ClubId): Promise<void> {
    for (const [key, openedAt] of [...this.byKey]) {
      const [clubId, memberId] = key.split(":");
      if (Number(clubId) !== from) continue;
      this.byKey.delete(key);
      const moved = InMemoryAddBookDialogs.key(to, Number(memberId) as MemberId);
      if (!this.byKey.has(moved)) this.byKey.set(moved, openedAt);
    }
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
