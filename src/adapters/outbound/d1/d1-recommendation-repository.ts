import type { RecommendationRepository } from "../../../application/ports/recommendation-repository.ts";
import type { BookId } from "../../../domain/book.ts";
import type { ClubId, MemberId } from "../../../domain/club.ts";
import type { Rating } from "../../../domain/recommendation.ts";

export class D1RecommendationRepository implements RecommendationRepository {
  constructor(private readonly db: D1Database) {}

  async recommend(clubId: ClubId, memberId: MemberId, bookId: BookId, rating: Rating, at: Date): Promise<"created" | "updated" | "book_not_found"> {
    // One batch = one transaction. The insert only writes while the Book is in the Club and does
    // nothing for an existing Recommendation, so whether it created the row says whether this is the
    // first Recommendation: two concurrent or retried taps can't both announce it (008 EDGE-001).
    // The update then sets the Rating (a no-op change right after the insert).
    const iso = at.toISOString();
    const [inserted, updated] = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO recommendations (chat_id, book_id, user_id, rating, created_at, updated_at)
           SELECT chat_id, id, ?, ?, ?, ? FROM books WHERE chat_id = ? AND id = ?
           ON CONFLICT (chat_id, book_id, user_id) DO NOTHING`,
        )
        .bind(memberId, rating, iso, iso, clubId, bookId),
      this.db
        .prepare("UPDATE recommendations SET rating = ?, updated_at = ? WHERE chat_id = ? AND book_id = ? AND user_id = ?")
        .bind(rating, iso, clubId, bookId, memberId),
    ]);
    if ((inserted?.meta.changes ?? 0) > 0) return "created";
    return (updated?.meta.changes ?? 0) > 0 ? "updated" : "book_not_found";
  }

  async withdraw(clubId: ClubId, memberId: MemberId, bookId: BookId): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM recommendations WHERE chat_id = ? AND book_id = ? AND user_id = ?")
      .bind(clubId, bookId, memberId)
      .run();
    return result.meta.changes > 0;
  }
}
