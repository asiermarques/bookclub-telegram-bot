import { type Book, bookLabel } from "../../../domain/book.ts";

const MAX_BUTTON_LABEL = 60;

/** A Book as an inline button label: its label (002 FR-006), truncated to stay readable. */
export function bookButtonLabel(book: Book): string {
  const label = bookLabel(book);
  return label.length <= MAX_BUTTON_LABEL ? label : `${label.slice(0, MAX_BUTTON_LABEL - 1)}…`;
}
