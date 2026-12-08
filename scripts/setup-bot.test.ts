import { Api } from "grammy";
import { describe, expect, it } from "vitest";
import { setupBot } from "./setup-bot.ts";

function recordingApi() {
  const api = new Api("123:abc");
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: (payload ?? {}) as Record<string, unknown> });
    const result = method === "getMe" ? { id: 1, is_bot: true, first_name: "Bot", username: "club_bot" } : true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { ok: true, result } as any;
  });
  return { api, calls };
}

describe("setupBot", () => {
  it("registers the webhook with the secret token", async () => {
    const { api, calls } = recordingApi();
    await setupBot(api, { webhookUrl: "https://bot.example.workers.dev/", webhookSecret: "s3cret" });
    const setWebhook = calls.find((call) => call.method === "setWebhook");
    expect(setWebhook?.payload).toMatchObject({
      url: "https://bot.example.workers.dev/",
      secret_token: "s3cret",
      allowed_updates: ["message", "callback_query", "my_chat_member"],
    });
  });

  it("registers the /book_* commands for group chats only, with English descriptions", async () => {
    const { api, calls } = recordingApi();
    await setupBot(api, { webhookUrl: "https://bot.example.workers.dev/", webhookSecret: "s3cret" });
    const setMyCommands = calls.find((call) => call.method === "setMyCommands");
    expect(setMyCommands?.payload.scope).toEqual({ type: "all_group_chats" });
    const commands = setMyCommands?.payload.commands as { command: string; description: string }[];
    expect(commands.map((c) => c.command)).toEqual(["book_add", "book_remove", "book_shelf", "book_want", "book_reading", "book_done", "book_abandon", "book_recommend"]);
    for (const { command, description } of commands) {
      expect(command).toMatch(/^book_[a-z_]+$/);
      expect(description).toMatch(/^[A-Z][A-Za-z ,'()-]+$/);
    }
  });

  it("registers every command as ephemeral, /book_add included, so only its sender sees it (003, 006, 007, 008)", async () => {
    const { api, calls } = recordingApi();
    await setupBot(api, { webhookUrl: "https://bot.example.workers.dev/", webhookSecret: "s3cret" });
    const commands = calls.find((call) => call.method === "setMyCommands")?.payload.commands as { command: string; is_ephemeral?: boolean }[];
    expect(commands.filter((c) => c.is_ephemeral === true).map((c) => c.command)).toEqual(["book_add", "book_remove", "book_shelf", "book_want", "book_reading", "book_done", "book_abandon", "book_recommend"]);
  });

  it("returns the bot info JSON to store as the BOT_INFO secret", async () => {
    const { api } = recordingApi();
    const botInfo = await setupBot(api, { webhookUrl: "https://bot.example.workers.dev/", webhookSecret: "s3cret" });
    expect(JSON.parse(botInfo)).toMatchObject({ username: "club_bot" });
  });
});
