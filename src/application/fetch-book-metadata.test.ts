import { beforeEach, describe, expect, it } from "vitest";
import { FakeMetadataExtractor, InMemoryBookRepository } from "../../test/support/in-memory.ts";
import type { BookId } from "../domain/book.ts";
import { toClubId, toMemberId } from "../domain/club.ts";
import { FetchBookMetadata } from "./fetch-book-metadata.ts";

const club = toClubId(-1);
const otherClub = toClubId(-2);

describe("FetchBookMetadata", () => {
  let books: InMemoryBookRepository;
  let extractor: FakeMetadataExtractor;
  let fetchMetadata: FetchBookMetadata;

  async function add(url: string, clubId = club): Promise<BookId> {
    const { book } = await books.addIfAbsent({ clubId, id: url, canonicalUrl: url, addedBy: toMemberId(1), addedAt: new Date(0) });
    return book.id;
  }

  beforeEach(() => {
    books = new InMemoryBookRepository();
    extractor = new FakeMetadataExtractor();
    fetchMetadata = new FetchBookMetadata(books, extractor);
  });

  it("saves the normalized metadata and marks the Book as extracted", async () => {
    const id = await add("https://example.com/dune");
    extractor.pages.set("https://example.com/dune", {
      title: " Dune ",
      author: "Frank Herbert",
      coverUrl: "https://covers.example.com/dune.jpg",
      isbn: "0441172717",
    });

    const result = await fetchMetadata.execute({ clubId: club, bookId: id });

    expect(result).toEqual({ kind: "extracted", book: expect.objectContaining({ title: "Dune", metadataStatus: "extracted" }) });
    expect(books.books[0]).toMatchObject({
      title: "Dune",
      author: "Frank Herbert",
      coverUrl: "https://covers.example.com/dune.jpg",
      isbn: "9780441172719",
      metadataStatus: "extracted",
    });
  });

  it("marks the Book as failed when nothing could be extracted", async () => {
    const id = await add("https://blocked.example.com/x");
    const result = await fetchMetadata.execute({ clubId: club, bookId: id });
    expect(result).toEqual({ kind: "failed", book: expect.objectContaining({ title: null, metadataStatus: "failed" }) });
  });

  it("marks the Book as failed when the page has no title, keeping what was found", async () => {
    const id = await add("https://example.com/no-title");
    extractor.pages.set("https://example.com/no-title", { coverUrl: "https://covers.example.com/a.jpg" });
    const result = await fetchMetadata.execute({ clubId: club, bookId: id });
    expect(result.kind).toBe("failed");
    expect(books.books[0]).toMatchObject({ coverUrl: "https://covers.example.com/a.jpg", metadataStatus: "failed" });
  });

  it("removes the new Book and points to the existing one when the ISBN is already in the Club", async () => {
    const firstId = await add("https://example.com/dune");
    extractor.pages.set("https://example.com/dune", { title: "Dune", isbn: "9780441172719" });
    await fetchMetadata.execute({ clubId: club, bookId: firstId });

    const secondId = await add("https://shop.example.com/dune");
    extractor.pages.set("https://shop.example.com/dune", { title: "Dune (paperback)", isbn: "0441172717" });
    const result = await fetchMetadata.execute({ clubId: club, bookId: secondId });

    expect(result).toEqual({ kind: "already_in_club", book: expect.objectContaining({ id: firstId, title: "Dune" }) });
    expect(books.books.map((book) => book.id)).toEqual([firstId]);
  });

  it("does not treat the same ISBN in another Club as a duplicate", async () => {
    extractor.pages.set("https://example.com/dune", { title: "Dune", isbn: "9780441172719" });
    await fetchMetadata.execute({ clubId: club, bookId: await add("https://example.com/dune") });
    const result = await fetchMetadata.execute({ clubId: otherClub, bookId: await add("https://example.com/dune", otherClub) });
    expect(result.kind).toBe("extracted");
  });

  it("reports a Book that no longer exists", async () => {
    expect(await fetchMetadata.execute({ clubId: club, bookId: "missing" })).toEqual({ kind: "gone" });
  });
});
