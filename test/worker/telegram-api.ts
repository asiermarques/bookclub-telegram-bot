import { vi } from "vitest";

export interface TelegramCall {
  method: string;
  payload: Record<string, unknown>;
}

/**
 * Replaces the global fetch so Bot API calls are recorded instead of sent.
 * Other URLs are delegated to `otherFetch` (defaults to a 404).
 * Bot API methods in `failing` are recorded and answered with a Telegram error (403).
 */
export function stubTelegramApi(
  otherFetch?: (request: Request) => Promise<Response>,
  { failing = [] }: { failing?: string[] } = {},
): TelegramCall[] {
  const calls: TelegramCall[] = [];
  let nextMessageId = 7000;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname !== "api.telegram.org") {
      return otherFetch ? otherFetch(request) : new Response("not found", { status: 404 });
    }
    const method = url.pathname.split("/").at(-1) ?? "";
    const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    calls.push({ method, payload });
    if (failing.includes(method)) {
      return Response.json({ ok: false, error_code: 403, description: "Forbidden: not enough rights" }, { status: 403 });
    }
    const result =
      method === "sendMessage"
        ? { message_id: nextMessageId++, date: 0, chat: { id: payload.chat_id, type: "supergroup" }, text: payload.text }
        : true;
    return Response.json({ ok: true, result });
  });
  return calls;
}
