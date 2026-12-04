import { describe, expect, it, vi } from "vitest";
import { LinkMetadataExtractor } from "./link-metadata-extractor.ts";

const serve = (routes: Record<string, () => Response>): typeof fetch =>
  async (input) => routes[String(input)]?.() ?? new Response("not found", { status: 404 });

describe("LinkMetadataExtractor", () => {
  it("extracts Book details from an HTML page", async () => {
    const extractor = new LinkMetadataExtractor(
      serve({
        "https://example.com/dune": () =>
          new Response('<html><head><meta property="og:title" content="Dune"></head></html>', {
            headers: { "content-type": "text/html" },
          }),
      }),
    );
    expect(await extractor.extract("https://example.com/dune")).toMatchObject({ title: "Dune" });
  });

  it("logs the domain and page title when a page has no Book details", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const extractor = new LinkMetadataExtractor(
      serve({
        "https://shop.example.com/x": () =>
          new Response("<html><head><title>Robot check</title></head></html>", { headers: { "content-type": "text/html" } }),
      }),
    );
    const metadata = await extractor.extract("https://shop.example.com/x");
    expect(metadata).toEqual({ title: null, author: null, coverUrl: null, isbn: null });
    expect(warn).toHaveBeenCalledWith('No Book details found on shop.example.com (page title: "Robot check")');
    warn.mockRestore();
  });

  it("extracts Book details from a JSON-LD document", async () => {
    const extractor = new LinkMetadataExtractor(
      serve({ "https://example.com/dune.jsonld": () => Response.json({ "@type": "Book", name: "Dune" }) }),
    );
    expect(await extractor.extract("https://example.com/dune.jsonld")).toMatchObject({ title: "Dune" });
  });

  it.each([
    ["a blocked page", "https://example.com/blocked"],
    ["a disallowed host", "https://127.0.0.1/x"],
  ])("returns null for %s and logs the domain", async (_case, url) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const extractor = new LinkMetadataExtractor(serve({ "https://example.com/blocked": () => new Response("no", { status: 403 }) }));
    expect(await extractor.extract(url)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(new URL(url).hostname));
    warn.mockRestore();
  });

  it("returns null when the network fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const extractor = new LinkMetadataExtractor(async () => {
      throw new TypeError("Network connection lost");
    });
    expect(await extractor.extract("https://example.com/x")).toBeNull();
    warn.mockRestore();
  });
});
