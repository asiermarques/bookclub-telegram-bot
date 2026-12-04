import type { BotCommand } from "grammy/types";

/** Commands advertised in group chats (registered with `setMyCommands`). */
export const BOOK_COMMANDS: BotCommand[] = [
  { command: "book_add", description: "Add a book to the club by its link" },
  { command: "book_remove", description: "Remove a book you added" },
  { command: "book_shelf", description: "List the club's books" },
  { command: "book_want", description: "Mark a club book as one you want to read" },
  { command: "book_reading", description: "Mark a club book as one you're reading" },
  { command: "book_done", description: "Mark a club book as one you finished" },
  { command: "book_abandon", description: "Mark a club book as one you abandoned" },
];
