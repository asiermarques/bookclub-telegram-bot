import { describe, expect, it } from "vitest";
import { guardedFetch, isAllowedUrl, USER_AGENT } from "./guarded-fetch.ts";

type FetchFn = typeof fetch;

const htmlResponse = (body = "<html></html>", headers: HeadersInit = { "content-type": "text/html; charset=utf-8" }) =>
  new Response(body, { headers });

const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

/** A fake fetch serving a fixed map of URL → response factory, recording the URLs requested. */
function sites(routes: Record<string, () => Response>) {
  const requested: string[] = [];
  const fetchFn: FetchFn = async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    return routes[url]?.() ?? new Response("not found", { status: 404 });
  };
  return { fetchFn, requested };
}

describe("isAllowedUrl", () => {
  it.each(["https://example.com/a", "https://books.example.co.uk/x?y=1"])("allows %s", (url) => {
    expect(isAllowedUrl(new URL(url))).toBe(true);
  });

  it.each([
    "http://example.com/a",
    "https://127.0.0.1/a",
    "https://2130706433/a",
    "https://[::1]/a",
    "https://10.0.0.5/a",
    "https://localhost/a",
    "https://api.localhost/a",
    "https://intranet/a",
    "https://printer.local/a",
    "https://example.com:8443/a",
    "https://user:pw@example.com/a",
  ])("rejects %s", (url) => {
    expect(isAllowedUrl(new URL(url))).toBe(false);
  });
});

describe("guardedFetch", () => {
  it("returns the decoded HTML of an allowed page", async () => {
    const { fetchFn } = sites({ "https://example.com/a": () => htmlResponse("<title>Ok</title>") });
    const document = await guardedFetch("https://example.com/a", fetchFn);
    expect(document).toMatchObject({ url: "https://example.com/a", kind: "html" });
    expect(await document.response.text()).toBe("<title>Ok</title>");
    expect(document.response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });

  it("identifies the bot with its own User-Agent", async () => {
    let userAgent: string | null = null;
    const fetchFn: FetchFn = async (_input, init) => {
      userAgent = new Headers(init?.headers).get("user-agent");
      return htmlResponse();
    };
    await guardedFetch("https://example.com/a", fetchFn);
    expect(userAgent).toBe(USER_AGENT);
  });

  it("returns JSON documents as json", async () => {
    const { fetchFn } = sites({ "https://example.com/a.json": () => htmlResponse("{}", { "content-type": "application/ld+json" }) });
    expect((await guardedFetch("https://example.com/a.json", fetchFn)).kind).toBe("json");
  });

  it("follows up to 3 redirects, revalidating each target", async () => {
    const { fetchFn, requested } = sites({
      "https://example.com/1": () => redirect("/2"),
      "https://example.com/2": () => redirect("https://www.example.com/3", 301),
      "https://www.example.com/3": () => redirect("https://www.example.com/4", 308),
      "https://www.example.com/4": () => htmlResponse("<p>end</p>"),
    });
    const document = await guardedFetch("https://example.com/1", fetchFn);
    expect(document.url).toBe("https://www.example.com/4");
    expect(requested).toHaveLength(4);
  });

  it("aborts after more than 3 redirects", async () => {
    const { fetchFn } = sites({
      "https://example.com/1": () => redirect("/2"),
      "https://example.com/2": () => redirect("/3"),
      "https://example.com/3": () => redirect("/4"),
      "https://example.com/4": () => redirect("/5"),
      "https://example.com/5": () => htmlResponse(),
    });
    await expect(guardedFetch("https://example.com/1", fetchFn)).rejects.toThrow(/redirects/);
  });

  it.each(["http://example.com/x", "https://127.0.0.1/x", "https://localhost/x"])(
    "aborts a redirect to the disallowed target %s without requesting it",
    async (target) => {
      const { fetchFn, requested } = sites({ "https://example.com/1": () => redirect(target), [target]: () => htmlResponse() });
      await expect(guardedFetch("https://example.com/1", fetchFn)).rejects.toThrow(/not allowed/);
      expect(requested).toEqual(["https://example.com/1"]);
    },
  );

  it("refuses to request a disallowed URL", async () => {
    const { fetchFn, requested } = sites({});
    await expect(guardedFetch("https://192.168.1.1/", fetchFn)).rejects.toThrow(/not allowed/);
    expect(requested).toEqual([]);
  });

  it("rejects content that is neither HTML nor JSON", async () => {
    const { fetchFn } = sites({ "https://example.com/a.pdf": () => htmlResponse("%PDF", { "content-type": "application/pdf" }) });
    await expect(guardedFetch("https://example.com/a.pdf", fetchFn)).rejects.toThrow(/content type/);
  });

  it("rejects error statuses", async () => {
    const { fetchFn } = sites({ "https://example.com/a": () => new Response("no", { status: 403 }) });
    await expect(guardedFetch("https://example.com/a", fetchFn)).rejects.toThrow(/403/);
  });

  it("stops reading at the byte cap", async () => {
    const { fetchFn } = sites({ "https://example.com/big": () => htmlResponse("a".repeat(5000)) });
    const document = await guardedFetch("https://example.com/big", fetchFn, { timeoutMs: 1000, maxRedirects: 3, maxBytes: 1024 });
    expect((await document.response.text()).length).toBe(1024);
  });

  it("stops downloading when the reader cancels", async () => {
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new TextEncoder().encode("<p>more</p>")),
      cancel: () => void (cancelled = true),
    });
    const { fetchFn } = sites({ "https://example.com/endless": () => new Response(endless, { headers: { "content-type": "text/html" } }) });
    const document = await guardedFetch("https://example.com/endless", fetchFn);
    const reader = document.response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toBe(true);
  });

  it("times out slow responses", async () => {
    const slow: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(guardedFetch("https://example.com/slow", slow, { timeoutMs: 20, maxRedirects: 3, maxBytes: 1024 })).rejects.toThrow();
  });
});
