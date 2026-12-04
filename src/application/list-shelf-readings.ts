import type { ClubId } from "../domain/club.ts";
import type { ReadingStatus } from "../domain/reading.ts";
import { SHELF_PAGE_SIZE } from "./list-shelf-books.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { BookReadings, ReadingRepository } from "./ports/reading-repository.ts";

/** The Shelf's two views of the Club's Readings (requisites 003): who is reading what now, and the history. */
export type ShelfReadingsView = "reading_now" | "history";

/** The Reading statuses each view shows, in the order of its sections. */
export const VIEW_STATUSES = {
  reading_now: ["reading", "want_to_read"],
  history: ["finished", "abandoned"],
} as const satisfies Record<ShelfReadingsView, readonly ReadingStatus[]>;

/**
 * One page of a Readings view: `bookReadings` has one item per Book and status, at most
 * SHELF_PAGE_SIZE. `page` is 0-based; there is always at least one page. A Club without Books
 * gets `no_books` instead.
 */
export type ShelfReadingsPage =
  | { kind: "page"; view: ShelfReadingsView; bookReadings: BookReadings[]; total: number; page: number; pageCount: number }
  | { kind: "no_books" };

/** The Club's Readings in a Shelf view, grouped by Book and status, one page at a time (003 US-002–US-004). */
export class ListShelfReadings {
  constructor(
    private readonly readings: ReadingRepository,
    private readonly books: BookRepository,
  ) {}

  async execute({ clubId, view, page }: { clubId: ClubId; view: ShelfReadingsView; page: number }): Promise<ShelfReadingsPage> {
    const statuses = VIEW_STATUSES[view];
    const total = await this.readings.countBookReadings(clubId, statuses);
    if (total === 0 && (await this.books.countBooks(clubId)) === 0) return { kind: "no_books" };
    const pageCount = Math.max(1, Math.ceil(total / SHELF_PAGE_SIZE));
    // A page from an older message may no longer exist once Readings changed: show the last one.
    const current = Math.min(Math.max(page, 0), pageCount - 1);
    const bookReadings =
      total === 0 ? [] : await this.readings.listBookReadings(clubId, statuses, { offset: current * SHELF_PAGE_SIZE, limit: SHELF_PAGE_SIZE });
    return { kind: "page", view, bookReadings, total, page: current, pageCount };
  }
}
