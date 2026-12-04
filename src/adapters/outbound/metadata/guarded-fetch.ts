/**
 * Fetching member-supplied links safely (ADR 0003): https only; no IP literals, localhost,
 * single-label or local hostnames, credentials or non-standard ports; a timeout; at most
 * N redirects, each revalidated; HTML or JSON only; reads capped at a byte limit.
 */

export interface FetchPolicy {
  timeoutMs: number;
  maxRedirects: number;
  maxBytes: number;
}

export const DEFAULT_FETCH_POLICY: FetchPolicy = { timeoutMs: 5_000, maxRedirects: 3, maxBytes: 1_000_000 };

export interface FetchedDocument {
  /** The final URL after redirects. */
  url: string;
  kind: "html" | "json";
  /**
   * The unread response, its body capped at the policy's byte limit. Read it as a stream so a
   * reader can stop as soon as it has what it needs; cancelling it stops the download.
   */
  response: Response;
}

export class FetchRefusedError extends Error {
  override name = "FetchRefusedError";
}

/**
 * Identifies the bot honestly. Without a User-Agent, sites such as Goodreads answer 403 to the
 * Worker; we name the bot rather than impersonate a browser.
 */
export const USER_AGENT = "BookClubBot/1.0 (Telegram bot; +https://github.com/asiermarques/bookclub-telegram-bot)";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

function isIpLiteral(hostname: string): boolean {
  // The URL parser normalizes every IPv4 form (decimal, octal, hex) to dotted quads; IPv6 is bracketed.
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[");
}

export function isAllowedUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    !isIpLiteral(host) &&
    host !== "localhost" &&
    host.includes(".") &&
    !LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

function documentKind(contentType: string | null): FetchedDocument["kind"] | null {
  const mediaType = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (mediaType === "text/html" || mediaType === "application/xhtml+xml") return "html";
  if (mediaType === "application/json" || mediaType === "application/ld+json") return "json";
  return null;
}

/** Passes through at most maxBytes of the body, then stops downloading. A truncated page is still useful. */
function capBytes(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let received = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (received >= maxBytes) {
        await reader.cancel();
        controller.close();
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      const chunk = value.byteLength > maxBytes - received ? value.subarray(0, maxBytes - received) : value;
      received += chunk.byteLength;
      controller.enqueue(chunk);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** Keeps the content type, so HTMLRewriter decodes the page with its declared charset. */
function cappedResponse(response: Response, maxBytes: number): Response {
  const headers = { "content-type": response.headers.get("content-type") ?? "" };
  return new Response(response.body ? capBytes(response.body, maxBytes) : null, { headers });
}

export async function guardedFetch(
  url: string,
  fetchFn: typeof fetch,
  policy: FetchPolicy = DEFAULT_FETCH_POLICY,
): Promise<FetchedDocument> {
  const signal = AbortSignal.timeout(policy.timeoutMs);
  let current = new URL(url);

  for (let redirects = 0; ; redirects++) {
    if (!isAllowedUrl(current)) throw new FetchRefusedError(`URL not allowed: ${current.hostname}`);

    const response = await fetchFn(current.toString(), {
      redirect: "manual",
      signal,
      headers: { accept: "text/html,application/xhtml+xml,application/json;q=0.9", "user-agent": USER_AGENT },
    });

    if (REDIRECT_STATUSES.has(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (location === null) throw new FetchRefusedError(`Redirect without location from ${current.hostname}`);
      if (redirects >= policy.maxRedirects) throw new FetchRefusedError(`Too many redirects from ${url}`);
      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new FetchRefusedError(`HTTP ${response.status} from ${current.hostname}`);
    }

    const kind = documentKind(response.headers.get("content-type"));
    if (kind === null) {
      await response.body?.cancel();
      throw new FetchRefusedError(`Unsupported content type from ${current.hostname}`);
    }

    return { url: current.toString(), kind, response: cappedResponse(response, policy.maxBytes) };
  }
}
