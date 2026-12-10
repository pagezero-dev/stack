import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { admin, emailOTP } from "better-auth/plugins"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { env } from "cloudflare:workers"

import config from "@/config"
import { getMainDb } from "@/db/main"
import * as schema from "@/db/main/schema"
import { sendAuthOtpEmail } from "@/email/templates.server"

import { ac, admin as adminRole, elite, premium, user } from "./access"
import { createCheckoutGuardPlugin, createPolarPlugins } from "./plugins/polar.server"
import { createAuthTurnstilePlugin } from "./plugins/turnstile.server"

const websiteHost = new URL(config.core.websiteUrl).host

export const auth = betterAuth({
  database: drizzleAdapter(getMainDb(), {
    provider: "sqlite",
    schema,
  }),
  baseURL: {
    allowedHosts: [websiteHost, `*-${websiteHost}`, "localhost:*"],
  },
  secret: env.BETTER_AUTH_SECRET,
  emailAndPassword: {
    enabled: false,
  },
  plugins: [
    createAuthTurnstilePlugin(),
    emailOTP({
      async sendVerificationOTP({ email, otp, type }) {
        if (type === "sign-in") {
          await sendAuthOtpEmail({ to: email, otp })
        }
      },
    }),
    admin({
      ac,
      roles: {
        admin: adminRole,
        user,
        premium,
        elite,
      },
    }),
    createCheckoutGuardPlugin(),
    createPolarPlugins(),
    tanstackStartCookies(),
  ],
})

export type Auth = typeof auth
