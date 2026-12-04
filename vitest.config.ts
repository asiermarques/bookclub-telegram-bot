import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["src/domain/**/*.test.ts", "src/application/**/*.test.ts", "src/adapters/inbound/**/*.test.ts", "test/lint/**/*.test.ts", "scripts/**/*.test.ts"],
        },
      },
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: "./wrangler.example.toml" },
            miniflare: {
              bindings: {
                BOT_TOKEN: "123456:TEST-TOKEN",
                WEBHOOK_SECRET: "test-webhook-secret",
                BOT_OPERATORS: "101", // ALICE in test/support/telegram.ts
                BOT_INFO: JSON.stringify({
                  id: 123456,
                  is_bot: true,
                  first_name: "Book Club",
                  username: "book_club_test_bot",
                  can_join_groups: true,
                  can_read_all_group_messages: false,
                  supports_inline_queries: false,
                  can_connect_to_business: false,
                  has_main_web_app: false,
                }),
                TEST_MIGRATIONS: await readD1Migrations("./migrations"),
              },
            },
          })),
        ],
        test: {
          name: "workers",
          include: ["src/adapters/outbound/**/*.test.ts", "test/worker/**/*.test.ts"],
          setupFiles: ["./test/worker/apply-migrations.ts"],
        },
      },
    ],
  },
});
