import { describe, expect, it } from "vitest";
import { extractFromHtml, findBookInJsonLd } from "./html-book-metadata.ts";

const page = (head: string, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("findBookInJsonLd", () => {
  it("reads a schema.org Book", () => {
    expect(
      findBookInJsonLd({
        "@context": "https://schema.org",
        "@type": "Book",
        name: "Dune",
        author: { "@type": "Person", name: "Frank Herbert" },
        image: "https://covers.example.com/dune.jpg",
        isbn: "9780441172719",
      }),
    ).toEqual({ title: "Dune", author: "Frank Herbert", coverUrl: "https://covers.example.com/dune.jpg", isbn: "9780441172719" });
  });

  it("finds the Book inside @graph, arrays and multi-typed nodes", () => {
    const data = {
      "@graph": [
        { "@type": "WebPage", name: "Shop" },
        { "@type": ["Product", "Book"], name: "Good Omens", author: [{ name: "Terry Pratchett" }, "Neil Gaiman"] },
      ],
    };
    expect(findBookInJsonLd([data])).toMatchObject({ title: "Good Omens", author: "Terry Pratchett, Neil Gaiman" });
  });

  it("reads image objects and ISBNs of work examples", () => {
    expect(
      findBookInJsonLd({
        "@type": "Book",
        name: "Dune",
        image: { "@type": "ImageObject", url: "https://covers.example.com/d.jpg" },
        workExample: [{ "@type": "Book", isbn: "0441172717" }],
      }),
    ).toMatchObject({ coverUrl: "https://covers.example.com/d.jpg", isbn: "0441172717" });
  });

  it("returns null when there is no Book", () => {
    expect(findBookInJsonLd({ "@type": "Product", name: "Lamp" })).toBeNull();
    expect(findBookInJsonLd("nonsense")).toBeNull();
  });
});

describe("extractFromHtml", () => {
  it("prefers JSON-LD and fills missing fields from OpenGraph", async () => {
    const html = page(
      `<meta property="og:title" content="Dune | Shop"><meta property="og:image" content="https://covers.example.com/og.jpg">` +
        jsonLd({ "@type": "Book", name: "Dune", author: "Frank Herbert" }),
    );
    expect(await extractFromHtml(html)).toEqual({
      title: "Dune",
      author: "Frank Herbert",
      coverUrl: "https://covers.example.com/og.jpg",
      isbn: null,
    });
  });

  it("finds JSON-LD in the body and skips invalid JSON-LD blocks", async () => {
    const html = page("", `<script type="application/ld+json">{not json</script>${jsonLd({ "@type": "Book", name: "Dune" })}`);
    expect((await extractFromHtml(html)).title).toBe("Dune");
  });

  it("falls back to OpenGraph book tags", async () => {
    const html = page(
      `<meta property="og:title" content="The Name of the Wind">` +
        `<meta property="books:author" content="Patrick Rothfuss">` +
        `<meta property="books:isbn" content="9780756404741">` +
        `<meta property="og:image" content="https://covers.example.com/notw.jpg">`,
    );
    expect(await extractFromHtml(html)).toEqual({
      title: "The Name of the Wind",
      author: "Patrick Rothfuss",
      coverUrl: "https://covers.example.com/notw.jpg",
      isbn: "9780756404741",
    });
  });

  it("ignores author tags that are profile URLs", async () => {
    const html = page(`<meta property="og:title" content="Dune"><meta property="book:author" content="https://example.com/frank">`);
    expect((await extractFromHtml(html)).author).toBeNull();
  });

  it("decodes HTML entities in attribute values", async () => {
    const html = page(`<meta property="og:title" content="Tom &amp; Jerry &#8212; &quot;Best&quot; &#x27;Of&#x27;">`);
    expect((await extractFromHtml(html)).title).toBe(`Tom & Jerry — "Best" 'Of'`);
  });

  it("returns empty metadata for a page without book data", async () => {
    expect(await extractFromHtml(page("<title>Hello</title>"))).toEqual({ title: null, author: null, coverUrl: null, isbn: null });
  });
});
