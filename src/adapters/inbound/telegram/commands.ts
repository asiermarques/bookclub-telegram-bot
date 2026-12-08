import type { BotCommand } from "grammy/types";

/**
 * Commands advertised in group chats (registered with `setMyCommands`). Ephemeral commands are seen
 * only by their sender and the bot, which answers privately (003 US-001, 006, 007 US-002).
 */
export const BOOK_COMMANDS: BotCommand[] = [
  { command: "book_add", description: "Add a book to the club by its link", is_ephemeral: true },
  { command: "book_remove", description: "Remove a book you added", is_ephemeral: true },
  { command: "book_shelf", description: "List the club's books", is_ephemeral: true },
  { command: "book_want", description: "Mark a club book as one you want to read", is_ephemeral: true },
  { command: "book_reading", description: "Mark a club book as one you're reading", is_ephemeral: true },
  { command: "book_done", description: "Mark a club book as one you finished", is_ephemeral: true },
  { command: "book_abandon", description: "Mark a club book as one you abandoned", is_ephemeral: true },
  { command: "book_recommend", description: "Recommend a club book with a star rating", is_ephemeral: true },
];
