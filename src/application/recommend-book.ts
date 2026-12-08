import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, Member } from "../domain/club.ts";
import type { Rating } from "../domain/recommendation.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { MemberDirectory } from "./ports/member-directory.ts";
import type { RecommendationRepository } from "./ports/recommendation-repository.ts";
import type { Clock } from "./ports/system.ts";

export type RecommendBookResult =
  | { kind: "recommended" | "rating_updated"; book: Book; rating: Rating }
  | { kind: "book_not_found" };

/**
 * Saves the Recommendation of the Member who acted (008 BR-003) of a Book of the Club, with a
 * Rating: `recommended` the first time (to be announced, FR-003), `rating_updated` when it replaces
 * an earlier Rating (FR-004). A Book id from a button is only trusted once found in this Club.
 */
export class RecommendBook {
  constructor(
    private readonly books: BookRepository,
    private readonly recommendations: RecommendationRepository,
    private readonly members: MemberDirectory,
    private readonly clock: Clock,
  ) {}

  async execute({ clubId, member, bookId, rating }: { clubId: ClubId; member: Member; bookId: BookId; rating: Rating }): Promise<RecommendBookResult> {
    const book = await this.books.findById(clubId, bookId);
    if (book === null) return { kind: "book_not_found" };
    const now = this.clock.now();
    // The write re-checks the Book, so a Book removed meanwhile never gets an orphan Recommendation.
    const outcome = await this.recommendations.recommend(clubId, member.id, bookId, rating, now);
    if (outcome === "book_not_found") return { kind: "book_not_found" };
    await this.members.record(member, now);
    return { kind: outcome === "created" ? "recommended" : "rating_updated", book, rating };
  }
}
