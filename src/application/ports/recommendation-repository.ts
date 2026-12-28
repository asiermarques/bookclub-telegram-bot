import type { Book, BookId } from "../../domain/book.ts";
import type { ClubId, MemberId } from "../../domain/club.ts";
import type { Rating, RatingSummary } from "../../domain/recommendation.ts";

/** A recommended Book on the Shelf's Recommended view (010): its Rating summary and who recommended it. */
export interface BookRecommendations {
  book: Book;
  rating: RatingSummary;
  /** In the order they recommended it. A null name: the Member is not in the member directory. */
  recommenders: { id: MemberId; displayName: string | null; rating: Rating }[];
}

/**
 * Recommendations of a Club. Every operation is scoped by a ClubId (ADR 0004). A Book's
 * Recommendations are removed together with the Book (`BookRepository.remove`).
 */
export interface RecommendationRepository {
  /**
   * Saves the Member's Recommendation of the Book with `rating`, replacing the Rating of an earlier
   * one (idempotent), only if the Book is in the Club. Says whether this call `created` it or
   * `updated` an existing one, from the write itself so two concurrent calls can't both create it;
   * `book_not_found` when the Book isn't in the Club, storing nothing.
   */
  recommend(clubId: ClubId, memberId: MemberId, bookId: BookId, rating: Rating, at: Date): Promise<"created" | "updated" | "book_not_found">;

  /** Deletes the Member's Recommendation of the Book (idempotent). Returns false if they had none. */
  withdraw(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean>;

  /** The Rating summary of each of these Books of the Club that has Recommendations (010 FR-001). */
  ratingsOf(clubId: ClubId, bookIds: readonly BookId[]): Promise<Map<BookId, RatingSummary>>;

  /** How many of the Club's Books have at least one Recommendation. */
  countRecommendedBooks(clubId: ClubId): Promise<number>;

  /**
   * A slice of the Club's recommended Books: highest average Rating first, then most
   * Recommendations, then the most recently changed, then by Book id (descending), so pages are
   * stable (010 FR-003). Recommenders are named with their current display name.
   */
  listRecommendedBooks(clubId: ClubId, range: { offset: number; limit: number }): Promise<BookRecommendations[]>;
}
