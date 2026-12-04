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

  it.each([
    ["https://www.amazon.es/gp/product/162466833X/ref=ox_sc_saved_image_10?smid=A8ZZTUQ8GZK8C&psc=1", "https://www.amazon.es/dp/162466833X"],
    [
      "https://www.amazon.es/dp/139443541X?ar_srct=T1&tag=noonsponge-20&linkCode=gt2&creatorsDisableRedirect=true",
      "https://www.amazon.es/dp/139443541X",
    ],
    ["https://www.amazon.com/One-Works-Here-Enterprises/dp/139443541X/ref=sr_1_1?keywords=x", "https://www.amazon.com/dp/139443541X"],
    ["https://amazon.co.uk/gp/aw/d/0756404738", "https://www.amazon.co.uk/dp/0756404738"],
    ["https://www.amazon.com.mx/exec/obidos/ASIN/843392092x", "https://www.amazon.com.mx/dp/843392092X"],
    ["https://www.amazon.de/dp/B0CW1KXJ4Q#customerReviews", "https://www.amazon.de/dp/B0CW1KXJ4Q"],
  ])("reduces the Amazon product link %j to its ASIN", (input, expected) => {
    expect(canonicalizeBookLink(input)).toBe(expected);
  });

  it.each([
    ["an Amazon page without an ASIN", "https://www.amazon.es/s?k=dune&ref=nb", "https://www.amazon.es/s?k=dune"],
    ["a look-alike domain", "https://www.amazon.es.example.com/dp/162466833X", "https://www.amazon.es.example.com/dp/162466833X"],
  ])("canonicalizes %s like any other link", (_case, input, expected) => {
    expect(canonicalizeBookLink(input)).toBe(expected);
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
