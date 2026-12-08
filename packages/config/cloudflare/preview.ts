import production from "./production.ts"

const preview = {
  ...production,
  d1: [
    {
      binding: "DB_MAIN",
      name: "stack-preview",
      id: "c496964a-ef30-4252-bda3-f3441bf780c7",
      migrationsDir: "./packages/db/main/migrations",
    },
  ],
}

export default preview
