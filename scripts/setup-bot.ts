/**
 * One-off bot setup: registers the webhook (with its secret token) and the group commands,
 * then prints the BOT_INFO JSON to store with `wrangler secret put BOT_INFO`.
 *
 * Usage:
 *   BOT_TOKEN=… WEBHOOK_SECRET=… WEBHOOK_URL=https://<worker>.workers.dev/ npm run bot:setup
 */
import { Api } from "grammy";
import { BOOK_COMMANDS } from "../src/adapters/inbound/telegram/commands.ts";

/** Update types the bot handles; the release verification checks Telegram reports exactly these. */
export const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"] as const;

export interface SetupOptions {
  webhookUrl: string;
  webhookSecret: string;
}

export async function setupBot(api: Api, options: SetupOptions): Promise<string> {
  await api.setWebhook(options.webhookUrl, {
    secret_token: options.webhookSecret,
    allowed_updates: [...ALLOWED_UPDATES],
  });
  await api.setMyCommands(BOOK_COMMANDS, { scope: { type: "all_group_chats" } });
  return JSON.stringify(await api.getMe());
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const botInfo = await setupBot(new Api(requireEnv("BOT_TOKEN")), {
    webhookUrl: requireEnv("WEBHOOK_URL"),
    webhookSecret: requireEnv("WEBHOOK_SECRET"),
  });
  console.log("Webhook and commands registered. Store this with `npx wrangler secret put BOT_INFO`:");
  console.log(botInfo);
}
