import production from "./production.ts"

const preview = {
  ...production,
  d1: [
    {
      binding: "DB_MAIN",
      name: "stack-preview",
      migrationsDir: "./packages/db/main/migrations",
    },
  ],
}

export default preview
