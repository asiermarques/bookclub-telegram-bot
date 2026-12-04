import { AddBook } from "../../src/application/add-book.ts";
import { FetchBookMetadata } from "../../src/application/fetch-book-metadata.ts";
import { CompleteBookMetadata } from "../../src/application/complete-book-metadata.ts";
import { RequestBookDetails } from "../../src/application/request-book-details.ts";
import { ListBooksAddedBy } from "../../src/application/list-books-added-by.ts";
import { RemoveBook } from "../../src/application/remove-book.ts";
import { MigrateClub } from "../../src/application/migrate-club.ts";
import { createBot } from "../../src/adapters/inbound/telegram/bot.ts";
import { FakeMetadataExtractor, fixedClock, InMemoryBookRepository, InMemoryMemberDirectory, sequentialIds } from "./in-memory.ts";
import { recordApiCalls, TEST_BOT_INFO } from "./telegram.ts";

/** A bot wired to real use cases over in-memory ports, with Bot API calls recorded. */
export function botFixture() {
  const books = new InMemoryBookRepository();
  const members = new InMemoryMemberDirectory();
  const extractor = new FakeMetadataExtractor();
  const background: Promise<unknown>[] = [];
  const bot = createBot({
    token: "123:abc",
    botInfo: TEST_BOT_INFO,
    useCases: {
      addBook: new AddBook(books, members, fixedClock(), sequentialIds()),
      migrateClub: new MigrateClub(books),
      fetchBookMetadata: new FetchBookMetadata(books, extractor),
      requestBookDetails: new RequestBookDetails(books),
      completeBookMetadata: new CompleteBookMetadata(books),
      listBooksAddedBy: new ListBooksAddedBy(books),
      removeBook: new RemoveBook(books),
    },
    waitUntil: (task) => background.push(task),
  });
  const calls = recordApiCalls(bot);
  return {
    bot,
    calls,
    books,
    members,
    extractor,
    /** Waits for work scheduled with ctx.waitUntil (as the Workers runtime would). */
    settle: async () => {
      while (background.length > 0) await background.shift();
    },
  };
}
