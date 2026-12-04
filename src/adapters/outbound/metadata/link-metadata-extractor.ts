import type { BookMetadataExtractor } from "../../../application/ports/book-metadata-extractor.ts";
import type { RawBookMetadata } from "../../../domain/book-metadata.ts";
import { DEFAULT_FETCH_POLICY, type FetchPolicy, guardedFetch } from "./guarded-fetch.ts";
import { extractFromHtml, findBookInJsonLd } from "./html-book-metadata.ts";

/** Reads Book details from a member-supplied link through the ADR 0003 fetch guards. */
export class LinkMetadataExtractor implements BookMetadataExtractor {
  constructor(
    private readonly fetchFn: typeof fetch,
    private readonly policy: FetchPolicy = DEFAULT_FETCH_POLICY,
  ) {}

  async extract(canonicalUrl: string): Promise<RawBookMetadata | null> {
    try {
      const document = await guardedFetch(canonicalUrl, this.fetchFn, this.policy);
      return document.kind === "json"
        ? findBookInJsonLd(JSON.parse(await document.response.text()))
        : await extractFromHtml(document.response);
    } catch (error) {
      // Unreadable links are expected (bot-blocking sites, timeouts, guard refusals): the Book
      // falls back to the manual title. Log the domain to see which sites need better extraction.
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(`Metadata extraction failed for ${new URL(canonicalUrl).hostname}: ${reason}`);
      return null;
    }
  }
}
