import { redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { env } from "cloudflare:workers"
import { z } from "zod"

import { parseFormData } from "@/form"

import { auth } from "../auth.server"
import {
  HUMAN_VERIFICATION_FAILED_MESSAGE,
  headersWithTurnstileToken,
} from "../plugins/turnstile.server"
import { getRedirectUrl } from "../redirect"

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  "Invalid OTP": "Invalid verification code",
  [HUMAN_VERIFICATION_FAILED_MESSAGE]: HUMAN_VERIFICATION_FAILED_MESSAGE,
}

export function getAuthErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback
  }
  return AUTH_ERROR_MESSAGES[error.message] ?? fallback
}

export const loginFormSchema = z.object({
  email: z.email(),
  otp: z.string().optional(),
  redirectTo: z.string().optional(),
  "cf-turnstile-response": z.string().optional(),
})

export const getLoginPageData = createServerFn({ method: "GET" })
  .validator((data: { redirectTo: string }) => data)
  .handler(async ({ data }) => {
    return {
      cloudflareTurnstilePublicKey: env.CLOUDFLARE_TURNSTILE_PUBLIC_KEY,
      redirectTo: getRedirectUrl(data.redirectTo),
    }
  })

export const loginFormAction = createServerFn({ method: "POST" })
  .validator((data: FormData) => parseFormData(loginFormSchema, data))
  .handler(async ({ data }) => {
    const { email, otp, redirectTo, "cf-turnstile-response": turnstileResponse } = data
    const headers = headersWithTurnstileToken(getRequestHeaders(), turnstileResponse)

    if (!otp) {
      try {
        await auth.api.sendVerificationOTP({
          body: {
            email,
            type: "sign-in",
          },
          headers,
        })
      } catch (error) {
        return {
          error: getAuthErrorMessage(error, "Failed to send an email"),
          email,
        }
      }

      return {
        email,
        success: "Check your email for temporary password",
      }
    }

    try {
      await auth.api.signInEmailOTP({
        body: {
          email,
          otp,
        },
        headers,
      })
    } catch (error) {
      return {
        error: getAuthErrorMessage(error, "Invalid verification code"),
        email,
      }
    }

    throw redirect({ to: getRedirectUrl(redirectTo) })
  })
