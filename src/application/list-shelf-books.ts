import type { Book, BookId } from "../domain/book.ts";
import type { ClubId, MemberId } from "../domain/club.ts";
import type { RatingSummary } from "../domain/recommendation.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { MemberDirectory } from "./ports/member-directory.ts";
import type { RecommendationRepository } from "./ports/recommendation-repository.ts";

export const SHELF_PAGE_SIZE = 10;

/**
 * One page of the Shelf's Books. `page` is 0-based; there is always at least one page.
 * `addedBy` is set when the page lists only the Books one Member added (null name: unknown Member).
 * `ratings` has the Rating summary of each Book on the page that has Recommendations (010 FR-001).
 */
export interface ShelfPage {
  books: Book[];
  ratings: ReadonlyMap<BookId, RatingSummary>;
  total: number;
  page: number;
  pageCount: number;
  addedBy: { id: MemberId; displayName: string | null } | null;
}

/** The Club's Books, or those one Member added, most recently added first, one page at a time (requisites 005). */
export class ListShelfBooks {
  constructor(
    private readonly books: BookRepository,
    private readonly members: MemberDirectory,
    private readonly recommendations: RecommendationRepository,
  ) {}

  async execute({ clubId, page, addedBy }: { clubId: ClubId; page: number; addedBy?: MemberId }): Promise<ShelfPage> {
    const total = await this.books.countBooks(clubId, addedBy);
    const pageCount = Math.max(1, Math.ceil(total / SHELF_PAGE_SIZE));
    // A page from an older message may no longer exist once Books were removed: show the last one.
    const current = Math.min(Math.max(page, 0), pageCount - 1);
    const books =
      total === 0 ? [] : await this.books.listNewestFirst(clubId, { offset: current * SHELF_PAGE_SIZE, limit: SHELF_PAGE_SIZE, addedBy });
    const ratings = await this.recommendations.ratingsOf(clubId, books.map((book) => book.id));
    const adder = addedBy === undefined ? null : { id: addedBy, displayName: await this.members.displayNameOf(addedBy) };
    return { books, ratings, total, page: current, pageCount, addedBy: adder };
  }
}
