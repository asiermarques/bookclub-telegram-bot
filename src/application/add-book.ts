import { type Book, canonicalizeBookLink } from "../domain/book.ts";
import type { ClubId, Member } from "../domain/club.ts";
import type { BookRepository } from "./ports/book-repository.ts";
import type { MemberDirectory } from "./ports/member-directory.ts";
import type { Clock, IdGenerator } from "./ports/system.ts";

export interface AddBookInput {
  clubId: ClubId;
  member: Member;
  link: string;
}

export type AddBookResult =
  | { kind: "added"; book: Book }
  | { kind: "already_in_club"; book: Book }
  | { kind: "invalid_link" };

/** A Member adds a Book to their Club by link (FR-001, FR-002, FR-006, ADR 0003). */
export class AddBook {
  constructor(
    private readonly books: BookRepository,
    private readonly members: MemberDirectory,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute({ clubId, member, link }: AddBookInput): Promise<AddBookResult> {
    const canonicalUrl = canonicalizeBookLink(link);
    if (canonicalUrl === null) return { kind: "invalid_link" };

    const now = this.clock.now();
    await this.members.record(member, now);
    const { book, created } = await this.books.addIfAbsent({
      clubId,
      id: this.ids.newId(),
      canonicalUrl,
      addedBy: member.id,
      addedAt: now,
    });
    return created ? { kind: "added", book } : { kind: "already_in_club", book };
  }
}
