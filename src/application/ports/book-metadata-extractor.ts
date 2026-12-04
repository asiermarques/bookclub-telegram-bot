import type { RawBookMetadata } from "../../domain/book-metadata.ts";

/** Reads Book details from a link. Returns null when the link can't be read (ADR 0003). */
export interface BookMetadataExtractor {
  extract(canonicalUrl: string): Promise<RawBookMetadata | null>;
}
