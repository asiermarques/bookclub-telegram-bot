import { describe, expect, it } from "vitest";
import { MAX_AUTHOR_LENGTH, MAX_TITLE_LENGTH, normalizeBookMetadata, normalizeIsbn, parseTitleAndAuthor } from "./book-metadata.ts";

describe("normalizeIsbn", () => {
  it.each([
    ["9780441172719", "9780441172719"],
    ["978-0-441-17271-9", "9780441172719"],
    ["ISBN 978 0 441 17271 9", "9780441172719"],
    ["0441172717", "9780441172719"],
    ["0-8044-2957-X", "9780804429573"],
  ])("normalizes %j to ISBN-13 %s", (raw, isbn) => {
    expect(normalizeIsbn(raw)).toBe(isbn);
  });

  it.each(["9780441172718", "0441172718", "12345", "", "abcdefghij"])("rejects the invalid ISBN %j", (raw) => {
    expect(normalizeIsbn(raw)).toBeNull();
  });
});

describe("normalizeBookMetadata", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeBookMetadata({ title: "  Dune\n  Messiah ", author: " Frank\tHerbert " })).toEqual({
      title: "Dune Messiah",
      author: "Frank Herbert",
      coverUrl: null,
      isbn: null,
    });
  });

  it("caps the length of untrusted text", () => {
    const metadata = normalizeBookMetadata({ title: "x".repeat(5000), author: "y".repeat(5000) });
    expect(metadata.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(metadata.title?.endsWith("…")).toBe(true);
    expect(metadata.author).toHaveLength(MAX_AUTHOR_LENGTH);
  });

  it("treats empty text as missing", () => {
    expect(normalizeBookMetadata({ title: "   ", author: "" })).toMatchObject({ title: null, author: null });
  });

  it("keeps only https cover URLs", () => {
    expect(normalizeBookMetadata({ coverUrl: "https://covers.example.com/a.jpg" }).coverUrl).toBe("https://covers.example.com/a.jpg");
    expect(normalizeBookMetadata({ coverUrl: "http://covers.example.com/a.jpg" }).coverUrl).toBeNull();
    expect(normalizeBookMetadata({ coverUrl: "javascript:alert(1)" }).coverUrl).toBeNull();
    expect(normalizeBookMetadata({ coverUrl: `https://example.com/${"a".repeat(3000)}` }).coverUrl).toBeNull();
  });

  it("normalizes the ISBN", () => {
    expect(normalizeBookMetadata({ isbn: "0441172717" }).isbn).toBe("9780441172719");
  });
});

describe("parseTitleAndAuthor", () => {
  it.each([
    ["Dune — Frank Herbert", { title: "Dune", author: "Frank Herbert" }],
    ["Dune – Frank Herbert", { title: "Dune", author: "Frank Herbert" }],
    ["Dune - Frank Herbert", { title: "Dune", author: "Frank Herbert" }],
    ["Dune—Frank Herbert", { title: "Dune", author: "Frank Herbert" }],
    ["  Dune  ", { title: "Dune", author: null }],
    ["Spider-Man: Homecoming", { title: "Spider-Man: Homecoming", author: null }],
    ["Dune — ", { title: "Dune", author: null }],
    ["Brave New World - Aldous Huxley - 1932", { title: "Brave New World", author: "Aldous Huxley - 1932" }],
  ])("parses %j", (text, expected) => {
    expect(parseTitleAndAuthor(text)).toEqual(expected);
  });

  it.each(["", "   ", " — Frank Herbert"])("rejects %j, which has no title", (text) => {
    expect(parseTitleAndAuthor(text)).toBeNull();
  });

  it("caps the length of what the Member typed", () => {
    expect(parseTitleAndAuthor(`${"x".repeat(1000)} — ${"y".repeat(1000)}`)).toEqual({
      title: expect.stringMatching(new RegExp(`^.{${MAX_TITLE_LENGTH}}$`)),
      author: expect.stringMatching(new RegExp(`^.{${MAX_AUTHOR_LENGTH}}$`)),
    });
  });
});
