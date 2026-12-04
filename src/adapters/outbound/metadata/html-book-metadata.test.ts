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
      pageTitle: null,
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
      pageTitle: null,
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

  it("reads a streamed page decoded with its declared charset", async () => {
    const html = page('<meta property="og:title" content="Cien años">');
    const latin1 = Uint8Array.from(html, (char) => char.charCodeAt(0)); // "ñ" is 0xF1 in ISO-8859-1.
    const response = new Response(latin1, { headers: { "content-type": "text/html; charset=iso-8859-1" } });
    expect((await extractFromHtml(response)).title).toBe("Cien años");
  });

  describe("stopping early on large pages", () => {
    /** A page served in chunks: its head, then the given body chunks. Counts how many chunks were pulled. */
    function streamedPage(head: string, body: string[]) {
      const chunks = [`<!doctype html><html><head>${head}</head><body>`, ...body, "</body></html>"];
      const read = { chunks: 0 };
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = chunks[read.chunks++];
          if (chunk === undefined) controller.close();
          else controller.enqueue(new TextEncoder().encode(chunk));
        },
      });
      return { response: new Response(stream, { headers: { "content-type": "text/html" } }), read, total: chunks.length };
    }
    const filler = Array.from({ length: 20 }, () => `<p>${"x".repeat(1000)}</p>`);

    it("stops reading once <head> has ended with a JSON-LD Book", async () => {
      const { response, read, total } = streamedPage(
        `<meta property="og:image" content="https://covers.example.com/og.jpg">${jsonLd({ "@type": "Book", name: "Dune" })}`,
        filler,
      );
      expect(await extractFromHtml(response)).toMatchObject({ title: "Dune", coverUrl: "https://covers.example.com/og.jpg" });
      expect(read.chunks).toBeLessThan(5);
      expect(total).toBe(22);
    });

    it("keeps reading the body when <head> has no JSON-LD Book", async () => {
      const { response, read, total } = streamedPage(`<meta property="og:title" content="Dune | Shop">`, [
        ...filler,
        jsonLd({ "@type": "Book", name: "Dune", author: "Frank Herbert" }),
        ...filler,
      ]);
      expect(await extractFromHtml(response)).toMatchObject({ title: "Dune", author: "Frank Herbert" });
      expect(read.chunks).toBeGreaterThan(filler.length);
      expect(read.chunks).toBeLessThan(total);
    });

    it("reads to the end when the page has no JSON-LD Book", async () => {
      const { response, read, total } = streamedPage(`<meta property="og:title" content="Dune">`, filler);
      expect((await extractFromHtml(response)).title).toBe("Dune");
      expect(read.chunks).toBeGreaterThanOrEqual(total);
    });
  });

  it("returns empty metadata for a page without book data", async () => {
    expect(await extractFromHtml(page("<title>Hello &amp; welcome</title>", "<svg><title>Icon</title></svg>"))).toEqual({
      title: null,
      author: null,
      coverUrl: null,
      isbn: null,
      pageTitle: "Hello & welcome",
    });
  });
});
