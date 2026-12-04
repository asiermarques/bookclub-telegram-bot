import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/worker.ts";
import { stubTelegramApi } from "./telegram-api.ts";

function webhookRequest(body: unknown, secret?: string): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (secret !== undefined) headers.set("X-Telegram-Bot-Api-Secret-Token", secret);
  return new Request("https://bot.example.com/", { method: "POST", headers, body: JSON.stringify(body) });
}

describe("webhook authentication", () => {
  it("rejects a request without the secret header with 401", async () => {
    const ctx = createExecutionContext();
    const response = await worker.fetch(webhookRequest({ update_id: 1 }), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(401);
  });

  it("rejects a request with a wrong secret header with 401", async () => {
    const ctx = createExecutionContext();
    const response = await worker.fetch(webhookRequest({ update_id: 1 }, "wrong"), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(401);
  });
});

describe("authenticated updates", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hands a valid update to the bot and responds 200", async () => {
    const telegram = stubTelegramApi();
    const ctx = createExecutionContext();
    const update = {
      update_id: 10,
      message: {
        message_id: 1,
        date: 0,
        chat: { id: 101, type: "private", first_name: "Alice" },
        from: { id: 101, is_bot: false, first_name: "Alice" },
        text: "/book_add",
        entities: [{ type: "bot_command", offset: 0, length: 9 }],
      },
    };
    const response = await worker.fetch(webhookRequest(update, env.WEBHOOK_SECRET), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(200);
    expect(telegram.map((call) => call.method)).toEqual(["sendMessage"]);
    expect(String(telegram[0]?.payload.text)).toContain("private book club bot");
  });
});
