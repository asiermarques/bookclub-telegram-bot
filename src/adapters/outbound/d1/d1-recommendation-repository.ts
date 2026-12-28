import type { BookRecommendations, RecommendationRepository } from "../../../application/ports/recommendation-repository.ts";
import type { BookId } from "../../../domain/book.ts";
import { type ClubId, type MemberId, toMemberId } from "../../../domain/club.ts";
import type { Rating, RatingSummary } from "../../../domain/recommendation.ts";
import { BOOK_COLUMNS, type BookRow, toBook } from "./book-row.ts";

/** One "?" per value: only placeholders are built into the SQL, values are always bound. */
const placeholders = (values: readonly unknown[]) => values.map(() => "?").join(", ");

const BOOK_COLUMNS_OF_B = BOOK_COLUMNS.split(", ")
  .map((column) => `b.${column}`)
  .join(", ");

/**
 * The Club's recommended Books with their average Rating, count and latest change, as the subquery
 * `g` (served by the primary key's (chat_id, book_id) prefix), joined to the Club's Books.
 */
const RECOMMENDED_BOOKS = `(SELECT book_id, AVG(rating) AS average, COUNT(*) AS count, MAX(updated_at) AS last_update
    FROM recommendations WHERE chat_id = ? GROUP BY book_id) g
   JOIN books b ON b.chat_id = ? AND b.id = g.book_id`;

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

  async ratingsOf(clubId: ClubId, bookIds: readonly BookId[]): Promise<Map<BookId, RatingSummary>> {
    if (bookIds.length === 0) return new Map();
    const { results } = await this.db
      .prepare(
        `SELECT book_id, AVG(rating) AS average, COUNT(*) AS count FROM recommendations
         WHERE chat_id = ? AND book_id IN (${placeholders(bookIds)}) GROUP BY book_id`,
      )
      .bind(clubId, ...bookIds)
      .all<{ book_id: string; average: number; count: number }>();
    return new Map(results.map((row) => [row.book_id, { average: row.average, count: row.count }]));
  }

  async countRecommendedBooks(clubId: ClubId): Promise<number> {
    const row = await this.db.prepare(`SELECT COUNT(*) AS total FROM ${RECOMMENDED_BOOKS}`).bind(clubId, clubId).first<{ total: number }>();
    return row?.total ?? 0;
  }

  async listRecommendedBooks(clubId: ClubId, { offset, limit }: { offset: number; limit: number }): Promise<BookRecommendations[]> {
    const { results: page } = await this.db
      .prepare(
        `SELECT g.average AS rating_average, g.count AS rating_count, ${BOOK_COLUMNS_OF_B} FROM ${RECOMMENDED_BOOKS}
         ORDER BY g.average DESC, g.count DESC, g.last_update DESC, g.book_id DESC LIMIT ? OFFSET ?`,
      )
      .bind(clubId, clubId, limit, offset)
      .all<BookRow & { rating_average: number; rating_count: number }>();
    if (page.length === 0) return [];

    const bookIds = page.map((row) => row.id);
    const { results: recommenders } = await this.db
      .prepare(
        `SELECT r.book_id, r.user_id, r.rating, m.display_name FROM recommendations r
         LEFT JOIN members m ON m.user_id = r.user_id
         WHERE r.chat_id = ? AND r.book_id IN (${placeholders(bookIds)})
         ORDER BY r.created_at, r.user_id`,
      )
      .bind(clubId, ...bookIds)
      .all<{ book_id: string; user_id: number; rating: Rating; display_name: string | null }>();

    return page.map((row) => ({
      book: toBook(row),
      rating: { average: row.rating_average, count: row.rating_count },
      recommenders: recommenders
        .filter((recommender) => recommender.book_id === row.id)
        .map((recommender) => ({ id: toMemberId(recommender.user_id), displayName: recommender.display_name, rating: recommender.rating })),
    }));
  }
}
