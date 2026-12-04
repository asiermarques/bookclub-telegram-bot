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
  text: string;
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

function decoderFor(contentType: string | null): TextDecoder {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8");
  } catch {
    return new TextDecoder("utf-8");
  }
}

/** Reads at most maxBytes of the body, then stops downloading. A truncated page is still useful. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const decoder = decoderFor(response.headers.get("content-type"));
  if (!response.body) return "";
  const reader = response.body.getReader();
  let text = "";
  let received = 0;
  while (received < maxBytes) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    const chunk = value.byteLength > maxBytes - received ? value.subarray(0, maxBytes - received) : value;
    received += chunk.byteLength;
    text += decoder.decode(chunk, { stream: true });
  }
  await reader.cancel();
  return text + decoder.decode();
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

    return { url: current.toString(), kind, text: await readCapped(response, policy.maxBytes) };
  }
}
