import type { CloudflareConfig } from "../../cloudflare/types.ts"

const production: CloudflareConfig = {
  d1: [
    {
      binding: "DB_MAIN",
      name: "stack-production",
      id: "1d07840d-fe3b-49e4-875c-c2464ca1229c",
      migrationsDir: "./packages/db/main/migrations",
    },
  ],
  vars: {
    CLOUDFLARE_TURNSTILE_PUBLIC_KEY: "0x4AAAAAABd1vnMC0VAcAlf3",
    NEWSLETTER_SEGMENT_ID: "f7ba881f-cec0-4c63-94ff-e3d5cc867f21",
  },
}

export default production
