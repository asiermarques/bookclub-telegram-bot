import type { BookId } from "../../domain/book.ts";
import type { ClubId, MemberId } from "../../domain/club.ts";
import type { Rating } from "../../domain/recommendation.ts";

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
}
