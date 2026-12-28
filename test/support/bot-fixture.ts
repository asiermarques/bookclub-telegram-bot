import { AddBook } from "../../src/application/add-book.ts";
import { AnswerAddBookDialog } from "../../src/application/answer-add-book-dialog.ts";
import { CancelAddBookDialog } from "../../src/application/cancel-add-book-dialog.ts";
import { OpenAddBookDialog } from "../../src/application/open-add-book-dialog.ts";
import { FetchBookMetadata } from "../../src/application/fetch-book-metadata.ts";
import { CompleteBookMetadata } from "../../src/application/complete-book-metadata.ts";
import { RequestBookDetails } from "../../src/application/request-book-details.ts";
import { ListBooksAddedBy } from "../../src/application/list-books-added-by.ts";
import { RemoveBook } from "../../src/application/remove-book.ts";
import { ListShelfBooks } from "../../src/application/list-shelf-books.ts";
import { ListShelfReadings } from "../../src/application/list-shelf-readings.ts";
import { ListShelfRecommendations } from "../../src/application/list-shelf-recommendations.ts";
import { ClearReadingStatus } from "../../src/application/clear-reading-status.ts";
import { SetReadingStatus } from "../../src/application/set-reading-status.ts";
import { PickBookToRecommend } from "../../src/application/pick-book-to-recommend.ts";
import { RecommendBook } from "../../src/application/recommend-book.ts";
import { WithdrawRecommendation } from "../../src/application/withdraw-recommendation.ts";
import { MigrateClub } from "../../src/application/migrate-club.ts";
import { AuthorizeClub } from "../../src/application/authorize-club.ts";
import { CheckClubAuthorization } from "../../src/application/check-club-authorization.ts";
import { RevokeClubAuthorization } from "../../src/application/revoke-club-authorization.ts";
import { BotOperators } from "../../src/domain/bot-operators.ts";
import { toClubId, toMemberId } from "../../src/domain/club.ts";
import { createBot } from "../../src/adapters/inbound/telegram/bot.ts";
import { FakeMetadataExtractor, fixedClock, InMemoryAddBookDialogs, InMemoryBookRepository, InMemoryClubAuthorizations, InMemoryMemberDirectory, InMemoryReadingRepository, InMemoryRecommendationRepository, sequentialIds } from "./in-memory.ts";
import { ALICE, CLUB_A, CLUB_B, recordApiCalls, TEST_BOT_INFO } from "./telegram.ts";

/**
 * A bot wired to real use cases over in-memory ports, with Bot API calls recorded.
 * ALICE is the only Bot operator unless `operators` says otherwise, and she authorized
 * CLUB_A and CLUB_B unless `authorizedClubs` says otherwise.
 * Bot API methods added to `failingApiMethods` answer with a Telegram error.
 */
export function botFixture({
  operators = String(ALICE.id),
  authorizedClubs = [CLUB_A, CLUB_B],
}: { operators?: string; authorizedClubs?: number[] } = {}) {
  const members = new InMemoryMemberDirectory();
  const readings = new InMemoryReadingRepository(members);
  const recommendations = new InMemoryRecommendationRepository(members);
  const books = new InMemoryBookRepository(readings, recommendations);
  const authorizations = new InMemoryClubAuthorizations();
  for (const chatId of authorizedClubs) authorizations.byClub.set(toClubId(chatId), { by: toMemberId(ALICE.id), at: new Date(0) });
  const extractor = new FakeMetadataExtractor();
  const dialogs = new InMemoryAddBookDialogs();
  const addBook = new AddBook(books, members, fixedClock(), sequentialIds());
  const background: Promise<unknown>[] = [];
  const bot = createBot({
    token: "123:abc",
    botInfo: TEST_BOT_INFO,
    useCases: {
      addBook,
      openAddBookDialog: new OpenAddBookDialog(dialogs, fixedClock()),
      answerAddBookDialog: new AnswerAddBookDialog(dialogs, addBook),
      cancelAddBookDialog: new CancelAddBookDialog(dialogs),
      migrateClub: new MigrateClub({
        moveClub: async (from, to) => {
          await books.moveClub(from, to);
          await readings.moveClub(from, to);
          await recommendations.moveClub(from, to);
          await authorizations.moveClub(from, to);
          await dialogs.moveClub(from, to);
        },
      }),
      authorizeClub: new AuthorizeClub(authorizations, BotOperators.parse(operators), fixedClock()),
      revokeClubAuthorization: new RevokeClubAuthorization(authorizations),
      checkClubAuthorization: new CheckClubAuthorization(authorizations),
      fetchBookMetadata: new FetchBookMetadata(books, extractor),
      requestBookDetails: new RequestBookDetails(books),
      completeBookMetadata: new CompleteBookMetadata(books),
      listBooksAddedBy: new ListBooksAddedBy(books),
      removeBook: new RemoveBook(books),
      listShelfBooks: new ListShelfBooks(books, members, recommendations),
      listShelfReadings: new ListShelfReadings(readings, books),
      listShelfRecommendations: new ListShelfRecommendations(recommendations, books),
      setReadingStatus: new SetReadingStatus(books, readings, members, fixedClock()),
      clearReadingStatus: new ClearReadingStatus(books, readings),
      pickBookToRecommend: new PickBookToRecommend(books),
      recommendBook: new RecommendBook(books, recommendations, members, fixedClock()),
      withdrawRecommendation: new WithdrawRecommendation(books, recommendations),
    },
    waitUntil: (task) => background.push(task),
  });
  const failingApiMethods = new Set<string>();
  const calls = recordApiCalls(bot, failingApiMethods);
  return {
    bot,
    calls,
    failingApiMethods,
    books,
    readings,
    recommendations,
    authorizations,
    members,
    extractor,
    dialogs,
    /** Waits for work scheduled with ctx.waitUntil (as the Workers runtime would). */
    settle: async () => {
      while (background.length > 0) await background.shift();
    },
  };
}
