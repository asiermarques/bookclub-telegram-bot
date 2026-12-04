import type { MessageEntity } from "grammy/types";

export interface BotIdentity {
  id: number;
  username?: string;
}

/**
 * If the message mentions this bot (`@username`, any case, or a text mention of its user),
 * returns the text after the mention, trimmed; otherwise null. Entity offsets are UTF-16 code
 * units, like JavaScript string indices.
 */
export function textAfterBotMention(text: string, entities: MessageEntity[], bot: BotIdentity): string | null {
  const handle = bot.username ? `@${bot.username}`.toLowerCase() : null;
  for (const entity of entities) {
    const mentionsBot =
      (entity.type === "mention" && handle !== null && text.slice(entity.offset, entity.offset + entity.length).toLowerCase() === handle) ||
      (entity.type === "text_mention" && entity.user.id === bot.id);
    if (mentionsBot) return text.slice(entity.offset + entity.length).trim();
  }
  return null;
}
