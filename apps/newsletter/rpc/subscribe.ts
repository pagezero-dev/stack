import { createServerFn } from "@tanstack/react-start"
import { getRequestHeader } from "@tanstack/react-start/server"
import { symmetricEncodeJWT } from "better-auth/crypto"
import { env } from "cloudflare:workers"
import { z } from "zod"

import { validateTurnstile } from "@/cloudflare/turnstile"
import config from "@/config"
import { sendNewsletterConfirmEmail } from "@/email/templates.server"
import { parseFormData } from "@/form"

import { buildConfirmUrl, NEWSLETTER_TOKEN_SALT } from "../newsletter.server"

const CONFIRM_TOKEN_EXPIRES_IN_SECONDS = 30 * 60

export const subscribeFormSchema = z.object({
  email: z.email(),
  "cf-turnstile-response": z.string().optional(),
})

export const subscribeFormAction = createServerFn({ method: "POST" })
  .validator((data: FormData) => parseFormData(subscribeFormSchema, data))
  .handler(async ({ data }) => {
    if (!env.BETTER_AUTH_SECRET) {
      throw new Error("BETTER_AUTH_SECRET is not set")
    }

    const { email, "cf-turnstile-response": turnstileResponse } = data

    const cloudflareTurnstileSecretKey = env.CLOUDFLARE_TURNSTILE_SECRET_KEY
    if (cloudflareTurnstileSecretKey) {
      const ip = getRequestHeader("CF-Connecting-IP")
      const isHuman = await validateTurnstile({
        secret: cloudflareTurnstileSecretKey,
        token: turnstileResponse,
        ip,
      })

      if (!isHuman) {
        throw new Error("Human verification failed")
      }
    }

    const token = await symmetricEncodeJWT(
      { email },
      env.BETTER_AUTH_SECRET,
      NEWSLETTER_TOKEN_SALT,
      CONFIRM_TOKEN_EXPIRES_IN_SECONDS,
    )
    const confirmUrl = buildConfirmUrl(config.core.websiteUrl, token)

    try {
      await sendNewsletterConfirmEmail({ to: email, confirmUrl })
    } catch {
      throw new Error("Failed to send confirmation email")
    }

    return {
      success: "Check your email to confirm your subscription",
    }
  })
