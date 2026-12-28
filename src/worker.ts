import { webhookCallback } from "grammy";
import type { BotFullInfo } from "grammy/types";
import { createBot } from "./adapters/inbound/telegram/bot.ts";
import { D1AddBookDialogs } from "./adapters/outbound/d1/d1-add-book-dialogs.ts";
import { D1ClubAuthorizations } from "./adapters/outbound/d1/d1-club-authorizations.ts";
import { D1ClubMigration } from "./adapters/outbound/d1/d1-club-migration.ts";
import { D1BookRepository } from "./adapters/outbound/d1/d1-book-repository.ts";
import { D1MemberDirectory } from "./adapters/outbound/d1/d1-member-directory.ts";
import { D1ReadingRepository } from "./adapters/outbound/d1/d1-reading-repository.ts";
import { D1RecommendationRepository } from "./adapters/outbound/d1/d1-recommendation-repository.ts";
import { LinkMetadataExtractor } from "./adapters/outbound/metadata/link-metadata-extractor.ts";
import { AddBook } from "./application/add-book.ts";
import { AnswerAddBookDialog } from "./application/answer-add-book-dialog.ts";
import { CancelAddBookDialog } from "./application/cancel-add-book-dialog.ts";
import { AuthorizeClub } from "./application/authorize-club.ts";
import { ClearReadingStatus } from "./application/clear-reading-status.ts";
import { CheckClubAuthorization } from "./application/check-club-authorization.ts";
import { CompleteBookMetadata } from "./application/complete-book-metadata.ts";
import { FetchBookMetadata } from "./application/fetch-book-metadata.ts";
import { ListBooksAddedBy } from "./application/list-books-added-by.ts";
import { ListShelfBooks } from "./application/list-shelf-books.ts";
import { ListShelfReadings } from "./application/list-shelf-readings.ts";
import { ListShelfRecommendations } from "./application/list-shelf-recommendations.ts";
import { MigrateClub } from "./application/migrate-club.ts";
import { OpenAddBookDialog } from "./application/open-add-book-dialog.ts";
import { PickBookToRecommend } from "./application/pick-book-to-recommend.ts";
import { RecommendBook } from "./application/recommend-book.ts";
import { RemoveBook } from "./application/remove-book.ts";
import { RequestBookDetails } from "./application/request-book-details.ts";
import { RevokeClubAuthorization } from "./application/revoke-club-authorization.ts";
import { SetReadingStatus } from "./application/set-reading-status.ts";
import { WithdrawRecommendation } from "./application/withdraw-recommendation.ts";
import type { Clock, IdGenerator } from "./application/ports/system.ts";
import { BotOperators } from "./domain/bot-operators.ts";

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  /** JSON of the bot's `getMe` result, so grammY never calls `getMe` per request. */
  BOT_INFO: string;
  /** Comma-separated Telegram user ids of the Bot operators. Missing or malformed: nobody (fail closed). */
  BOT_OPERATORS?: string;
}

const SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";

function hasValidSecret(request: Request, expected: string): boolean {
  const provided = request.headers.get(SECRET_HEADER);
  if (provided === null || expected === "") return false;
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

const systemClock: Clock = { now: () => new Date() };
const randomIds: IdGenerator = { newId: () => crypto.randomUUID() };

/** Composition root: adapters and use cases are wired by hand, per request. */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!hasValidSecret(request, env.WEBHOOK_SECRET)) {
      return new Response("Unauthorized", { status: 401 });
    }
    const books = new D1BookRepository(env.DB);
    const members = new D1MemberDirectory(env.DB);
    const authorizations = new D1ClubAuthorizations(env.DB);
    const readings = new D1ReadingRepository(env.DB);
    const dialogs = new D1AddBookDialogs(env.DB);
    const recommendations = new D1RecommendationRepository(env.DB);
    const addBook = new AddBook(books, members, systemClock, randomIds);
    const bot = createBot({
      token: env.BOT_TOKEN,
      botInfo: JSON.parse(env.BOT_INFO) as BotFullInfo,
      useCases: {
        addBook,
        openAddBookDialog: new OpenAddBookDialog(dialogs, systemClock),
        answerAddBookDialog: new AnswerAddBookDialog(dialogs, addBook),
        cancelAddBookDialog: new CancelAddBookDialog(dialogs),
        migrateClub: new MigrateClub(new D1ClubMigration(env.DB)),
        authorizeClub: new AuthorizeClub(authorizations, BotOperators.parse(env.BOT_OPERATORS), systemClock),
        revokeClubAuthorization: new RevokeClubAuthorization(authorizations),
        checkClubAuthorization: new CheckClubAuthorization(authorizations),
        fetchBookMetadata: new FetchBookMetadata(books, new LinkMetadataExtractor((input, init) => fetch(input, init))),
        requestBookDetails: new RequestBookDetails(books),
        completeBookMetadata: new CompleteBookMetadata(books),
        listBooksAddedBy: new ListBooksAddedBy(books),
        removeBook: new RemoveBook(books),
        listShelfBooks: new ListShelfBooks(books, members, recommendations),
        listShelfReadings: new ListShelfReadings(readings, books),
        listShelfRecommendations: new ListShelfRecommendations(recommendations, books),
        setReadingStatus: new SetReadingStatus(books, readings, members, systemClock),
        clearReadingStatus: new ClearReadingStatus(books, readings),
        pickBookToRecommend: new PickBookToRecommend(books),
        recommendBook: new RecommendBook(books, recommendations, members, systemClock),
        withdrawRecommendation: new WithdrawRecommendation(books, recommendations),
      },
      waitUntil: (task) => ctx.waitUntil(task),
    });
    return webhookCallback(bot, "cloudflare-mod", { secretToken: env.WEBHOOK_SECRET })(request);
  },
} satisfies ExportedHandler<Env>;
