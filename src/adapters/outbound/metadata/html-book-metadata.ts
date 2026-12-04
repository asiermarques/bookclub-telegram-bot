import type { BookMetadata, RawBookMetadata } from "../../../domain/book-metadata.ts";

type Json = unknown;

const asArray = (value: Json): Json[] => (Array.isArray(value) ? value : value == null ? [] : [value]);

function isObject(value: Json): value is Record<string, Json> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasType(node: Record<string, Json>, type: string): boolean {
  // Accepts "Book", "schema:Book" and "https://schema.org/Book".
  return asArray(node["@type"]).some((t) => typeof t === "string" && t.split(/[/:]/).at(-1) === type);
}

function text(value: Json): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return null;
}

function nameOf(value: Json): string | null {
  return text(value) ?? (isObject(value) ? text(value.name) : null);
}

function urlOf(value: Json): string | null {
  const first = asArray(value)[0];
  return text(first) ?? (isObject(first) ? text(first.url) ?? text(first.contentUrl) : null);
}

function* nodes(data: Json): Generator<Record<string, Json>> {
  for (const item of asArray(data)) {
    if (!isObject(item)) continue;
    yield item;
    if (item["@graph"] !== undefined) yield* nodes(item["@graph"]);
  }
}

/** Finds the first schema.org Book in a JSON-LD document. */
export function findBookInJsonLd(data: Json): RawBookMetadata | null {
  for (const node of nodes(data)) {
    if (!hasType(node, "Book")) continue;
    const authors = asArray(node.author).map(nameOf).filter((name): name is string => name !== null);
    const isbn =
      text(node.isbn) ?? asArray(node.workExample).map((w) => (isObject(w) ? text(w.isbn) : null)).find(Boolean) ?? null;
    return {
      title: nameOf(node.name),
      author: authors.length > 0 ? authors.join(", ") : null,
      coverUrl: urlOf(node.image),
      isbn,
    };
  }
  return null;
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTMLRewriter hands attribute values over undecoded. */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

const isUrl = (value: string) => /^https?:\/\//i.test(value);

function parseJsonLdBlock(block: string): RawBookMetadata | null {
  try {
    return findBookInJsonLd(JSON.parse(block));
  } catch {
    return null; // Malformed JSON-LD is common; the next block may do.
  }
}

/**
 * Reads Book details from an HTML page (ADR 0003): JSON-LD schema.org/Book first, then
 * OpenGraph (`og:title`, `og:image`, `books:author`, `books:isbn`) for missing fields.
 *
 * The page is parsed as it streams in, and reading stops once `<head>` has ended and a JSON-LD
 * Book has been found: OpenGraph lives in `<head>`, so nothing further can improve the result.
 * Book pages can weigh ~1 MB (Goodreads) while all their data sits in the first few KB.
 */
export interface HtmlBookMetadata extends BookMetadata {
  /** The page's `<title>`, kept only to diagnose pages where no Book details were found. */
  pageTitle: string | null;
}

export async function extractFromHtml(page: Response | string): Promise<HtmlBookMetadata> {
  const meta = new Map<string, string>();
  // Written by the rewriter's handlers as the page streams in.
  const state: { jsonLdBlock: string; fromJsonLd: RawBookMetadata | null; headEnded: boolean; pageTitle: string } = {
    jsonLdBlock: "",
    fromJsonLd: null,
    headEnded: false,
    pageTitle: "",
  };

  const transformed = new HTMLRewriter()
    .on('script[type="application/ld+json"]', {
      text: (chunk) => {
        if (state.fromJsonLd) return;
        state.jsonLdBlock += chunk.text;
        if (!chunk.lastInTextNode) return;
        state.fromJsonLd = parseJsonLdBlock(state.jsonLdBlock);
        state.jsonLdBlock = "";
      },
    })
    .on("meta", {
      element: (element) => {
        const key = (element.getAttribute("property") ?? element.getAttribute("name"))?.toLowerCase();
        const content = element.getAttribute("content");
        if (key && content && !meta.has(key)) meta.set(key, decodeEntities(content));
      },
    })
    .on("head > title", {
      text: (chunk) => void (state.pageTitle += chunk.text),
    })
    .on("head", {
      element: (element) => element.onEndTag(() => void (state.headEnded = true)),
    })
    .transform(typeof page === "string" ? new Response(page) : page);

  const reader = transformed.body?.getReader();
  while (reader) {
    const { done } = await reader.read();
    if (done) break;
    if (state.headEnded && state.fromJsonLd) {
      await reader.cancel();
      break;
    }
  }
  const { fromJsonLd } = state;

  const ogAuthor = meta.get("books:author") ?? meta.get("book:author");
  return {
    title: fromJsonLd?.title ?? meta.get("og:title") ?? null,
    author: fromJsonLd?.author ?? (ogAuthor && !isUrl(ogAuthor) ? ogAuthor : null),
    coverUrl: fromJsonLd?.coverUrl ?? meta.get("og:image:secure_url") ?? meta.get("og:image") ?? null,
    isbn: fromJsonLd?.isbn ?? meta.get("books:isbn") ?? meta.get("book:isbn") ?? null,
    pageTitle: decodeEntities(state.pageTitle).trim() || null,
  };
}
