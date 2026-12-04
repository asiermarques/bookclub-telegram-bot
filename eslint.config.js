import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".wrangler/", "worker-configuration.d.ts"] },
  ...tseslint.configs.recommended,
  {
    // Hexagonal dependency rule (ADR 0002): the core never touches infrastructure.
    files: ["src/domain/**/*.ts", "src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["grammy", "grammy/*"], message: "domain/application must not depend on grammY (ADR 0002)." },
            { group: ["cloudflare:*", "@cloudflare/*"], message: "domain/application must not depend on Cloudflare (ADR 0002)." },
            { group: ["**/adapters/**", "**/worker", "**/worker.ts"], message: "Dependencies point inward (ADR 0002)." },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "Network access belongs in an outbound adapter (ADR 0002)." },
        { name: "HTMLRewriter", message: "HTML parsing belongs in an outbound adapter (ADR 0002)." },
      ],
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
);
