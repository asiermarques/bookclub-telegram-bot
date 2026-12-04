import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { Update } from "grammy/types";
import worker from "../../src/worker.ts";
import { ALICE, botMembershipUpdate } from "../support/telegram.ts";

/** The bot's user id in the Worker test env (BOT_INFO in vitest.config.ts). */
export const BOT_ID = 123456;

/** Delivers an update through the real Worker (auth, composition root, D1) and waits for background work. */
export async function sendUpdate(update: Update): Promise<Response> {
  const ctx = createExecutionContext();
  const request = new Request("https://bot.example.com/", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": env.WEBHOOK_SECRET },
    body: JSON.stringify(update),
  });
  const response = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

/** Makes the group an authorized Club the way production does: ALICE, a Bot operator, adds the bot. */
export async function authorizeClub(chatId: number): Promise<void> {
  await sendUpdate(botMembershipUpdate({ chatId, from: ALICE, botId: BOT_ID, oldStatus: "left", newStatus: "member" }));
}

export interface BookRow {
  chat_id: number;
  id: string;
  canonical_url: string;
  added_by: number;
  title: string | null;
  author: string | null;
  cover_url: string | null;
  isbn: string | null;
  metadata_status: string;
}

export async function booksOf(chatId: number): Promise<BookRow[]> {
  const { results } = await env.DB.prepare("SELECT * FROM books WHERE chat_id = ? ORDER BY added_at, id").bind(chatId).all<BookRow>();
  return results;
}
