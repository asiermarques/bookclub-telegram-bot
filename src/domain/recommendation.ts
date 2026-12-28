import type { BookId } from "./book.ts";
import type { ClubId, MemberId } from "./club.ts";

/** How many stars, 1 to 5, a Member gives a Book they recommend (requisites 008 BR-002). */
export type Rating = 1 | 2 | 3 | 4 | 5;

/** The Rating for `value`, or null when it isn't a whole number from 1 to 5. */
export function toRating(value: number): Rating | null {
  return Number.isInteger(value) && value >= 1 && value <= 5 ? (value as Rating) : null;
}

/** A Member recommending a Book to their Club, with a Rating: at most one per Member and Book (BR-001). */
export interface Recommendation {
  clubId: ClubId;
  bookId: BookId;
  memberId: MemberId;
  rating: Rating;
  updatedAt: Date;
}

/** What a Club thinks of a Book: the average Rating of its Recommendations and how many there are (010). */
export interface RatingSummary {
  average: number;
  count: number;
}
