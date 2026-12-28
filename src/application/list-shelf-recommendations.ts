import type { ClubId } from "../domain/club.ts";
import { SHELF_PAGE_SIZE } from "./list-shelf-books.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { BookRecommendations, RecommendationRepository } from "./ports/recommendation-repository.ts";

/**
 * One page of the Recommended view: `bookRecommendations` has at most SHELF_PAGE_SIZE Books.
 * `page` is 0-based; there is always at least one page. A Club without Books gets `no_books` instead.
 */
export type ShelfRecommendationsPage =
  | { kind: "page"; bookRecommendations: BookRecommendations[]; total: number; page: number; pageCount: number }
  | { kind: "no_books" };

/** The Club's recommended Books on the Shelf, best rated first, one page at a time (010 FR-003). */
export class ListShelfRecommendations {
  constructor(
    private readonly recommendations: RecommendationRepository,
    private readonly books: BookRepository,
  ) {}

  async execute({ clubId, page }: { clubId: ClubId; page: number }): Promise<ShelfRecommendationsPage> {
    const total = await this.recommendations.countRecommendedBooks(clubId);
    if (total === 0 && (await this.books.countBooks(clubId)) === 0) return { kind: "no_books" };
    const pageCount = Math.max(1, Math.ceil(total / SHELF_PAGE_SIZE));
    // A page from an older message may no longer exist once Recommendations changed: show the last one.
    const current = Math.min(Math.max(page, 0), pageCount - 1);
    const bookRecommendations =
      total === 0 ? [] : await this.recommendations.listRecommendedBooks(clubId, { offset: current * SHELF_PAGE_SIZE, limit: SHELF_PAGE_SIZE });
    return { kind: "page", bookRecommendations, total, page: current, pageCount };
  }
}
