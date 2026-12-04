import type { BotCommand } from "grammy/types";

/**
 * Commands advertised in group chats (registered with `setMyCommands`). `/book_shelf` is ephemeral
 * (003 US-001): only its sender and the bot see it, and the bot answers with a private Shelf.
 */
export const BOOK_COMMANDS: BotCommand[] = [
  { command: "book_add", description: "Add a book to the club by its link" },
  { command: "book_remove", description: "Remove a book you added" },
  { command: "book_shelf", description: "List the club's books", is_ephemeral: true },
  { command: "book_want", description: "Mark a club book as one you want to read" },
  { command: "book_reading", description: "Mark a club book as one you're reading" },
  { command: "book_done", description: "Mark a club book as one you finished" },
  { command: "book_abandon", description: "Mark a club book as one you abandoned" },
];
