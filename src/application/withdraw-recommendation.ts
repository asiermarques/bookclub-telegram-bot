import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { RecommendationRepository } from "./ports/recommendation-repository.ts";

export type WithdrawRecommendationResult =
  | { kind: "withdrawn"; book: Book }
  | { kind: "not_recommender" }
  | { kind: "nothing_to_withdraw"; book: Book }
  | { kind: "book_not_found" };

/**
 * Takes back a Recommendation from its announcement (008 FR-005): only the recommender the button
 * names can withdraw it, no admin exception (BR-003). A Book id from a button is only trusted once
 * found in this Club (ADR 0004).
 */
export class WithdrawRecommendation {
  constructor(
    private readonly books: BookRepository,
    private readonly recommendations: RecommendationRepository,
  ) {}

  async execute({ clubId, memberId, recommenderId, bookId }: { clubId: ClubId; memberId: MemberId; recommenderId: MemberId; bookId: BookId }): Promise<WithdrawRecommendationResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "book_not_found" };
    if (memberId !== recommenderId) return { kind: "not_recommender" };
    const withdrawn = await this.recommendations.withdraw(clubId, memberId, bookId);
    return { kind: withdrawn ? "withdrawn" : "nothing_to_withdraw", book };
  }
}
