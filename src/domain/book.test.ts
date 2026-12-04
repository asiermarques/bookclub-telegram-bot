import { describe, expect, it } from "vitest";
import { type Book, bookLabel, bookLinkLabel, canonicalizeBookLink } from "./book.ts";
import { toClubId, toMemberId } from "./club.ts";

describe("canonicalizeBookLink", () => {
  it("keeps a clean https link as is", () => {
    expect(canonicalizeBookLink("https://example.com/books/123")).toBe("https://example.com/books/123");
  });

  it.each([
    "https://example.com/books/123?utm_source=tg",
    "https://example.com/books/123?utm_source=tg&utm_medium=chat&ref=home",
    "https://example.com/books/123?fbclid=abc&gclid=def",
    "https://example.com/books/123#reviews",
    "https://EXAMPLE.com:443/books/123/",
    "  https://example.com/books/123  ",
  ])("strips tracking noise from %j", (input) => {
    expect(canonicalizeBookLink(input)).toBe("https://example.com/books/123");
  });

  it("keeps meaningful query parameters", () => {
    expect(canonicalizeBookLink("https://example.com/item?id=42&utm_source=x")).toBe("https://example.com/item?id=42");
  });

  it.each(["", "not a url", "http://example.com/books/123", "ftp://example.com/book", "https://user:pass@example.com/b", "example.com/books/123"])(
    "rejects %j",
    (input) => {
      expect(canonicalizeBookLink(input)).toBeNull();
    },
  );
});

describe("bookLinkLabel", () => {
  it.each([
    ["https://example.com/books/123", "example.com/books/123"],
    ["https://www.example.com/books/123?id=4", "example.com/books/123"],
    ["https://example.com/", "example.com"],
  ])("labels %s as %s", (url, label) => {
    expect(bookLinkLabel(url)).toBe(label);
  });
});

describe("bookLabel", () => {
  const book: Book = {
    clubId: toClubId(-1),
    id: "b1",
    canonicalUrl: "https://example.com/books/123",
    title: null,
    author: null,
    coverUrl: null,
    isbn: null,
    metadataStatus: "pending",
    addedBy: toMemberId(1),
    addedAt: new Date(0),
  };

  it("uses the link-derived label while the Book has no title", () => {
    expect(bookLabel(book)).toBe("example.com/books/123");
  });

  it("uses the title, plus the author when known", () => {
    expect(bookLabel({ ...book, title: "Dune" })).toBe("Dune");
    expect(bookLabel({ ...book, title: "Dune", author: "Frank Herbert" })).toBe("Dune — Frank Herbert");
  });
});
