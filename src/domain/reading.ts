import type { BookId } from "./book.ts";
import type { ClubId, MemberId } from "./club.ts";

/** Where a Member stands with a Book (PRODUCT.md "Domain terms"). */
export type ReadingStatus = "want_to_read" | "reading" | "finished" | "abandoned";

/** A Member's relationship with a Book in a Club: at most one per Member and Book (002 BR-001). */
export interface Reading {
  clubId: ClubId;
  memberId: MemberId;
  bookId: BookId;
  status: ReadingStatus;
  updatedAt: Date;
}
