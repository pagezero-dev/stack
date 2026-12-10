import type { BetterAuthPlugin, HookEndpointContext } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { env } from "cloudflare:workers"

import { validateTurnstile } from "@/cloudflare/turnstile"

/**
 * Primary header, matching the Turnstile widget form field name.
 * Fallback `x-turnstile-token` for clients that cannot set `cf-turnstile-response`.
 * Tokens are read from headers so the request body is never consumed.
 */
export const TURNSTILE_RESPONSE_HEADER = "cf-turnstile-response"
const TURNSTILE_TOKEN_HEADERS = [TURNSTILE_RESPONSE_HEADER, "x-turnstile-token"] as const

export const HUMAN_VERIFICATION_FAILED_MESSAGE = "Human verification failed"

/**
 * Public Better Auth paths that send mail or establish a session.
 * Matched on Better Auth's endpoint path (`/email-otp/...`), not the incoming
 * page URL, so the same gate covers HTTP `/api/auth/*` and `auth.api.*`.
 */
const TURNSTILE_PROTECTED_AUTH_PATHS = new Set([
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
])

function normalizeAuthPath(path: string) {
  const normalized = path.replace(/\/+$/, "") || "/"
  return normalized.startsWith("/") ? normalized : `/${normalized}`
}

function getTurnstileToken(headers: Headers) {
  for (const header of TURNSTILE_TOKEN_HEADERS) {
    const value = headers.get(header)
    if (value) {
      return value
    }
  }
  return undefined
}

function headersFromUnknown(headers: Headers | HeadersInit | undefined) {
  if (!headers) {
    return new Headers()
  }
  return headers instanceof Headers ? headers : new Headers(headers)
}

export function isAuthTurnstileRequired(path: string) {
  return TURNSTILE_PROTECTED_AUTH_PATHS.has(normalizeAuthPath(path))
}

export function headersWithTurnstileToken(headers: HeadersInit, token?: string) {
  const next = new Headers(headers)
  if (token) {
    next.set(TURNSTILE_RESPONSE_HEADER, token)
  }
  return next
}

/**
 * Returns true when the request may proceed. Skips siteverify when the
 * Turnstile secret is unset/empty (local/e2e). Fails closed otherwise.
 */
export async function verifyAuthTurnstile(headers: Headers): Promise<boolean> {
  const secret = env.CLOUDFLARE_TURNSTILE_SECRET_KEY
  if (!secret) {
    return true
  }

  const token = getTurnstileToken(headers)
  const ip = headers.get("CF-Connecting-IP")

  try {
    return await validateTurnstile({
      secret,
      token,
      ip,
    })
  } catch {
    return false
  }
}

/**
 * Better Auth plugin: one Turnstile gate for HTTP `/api/auth/*` and in-process
 * `auth.api.*` (login RPC). Polar webhook/checkout/portal paths are not matched.
 */
export function createAuthTurnstilePlugin() {
  return {
    id: "auth-turnstile",
    hooks: {
      before: [
        {
          matcher(ctx: HookEndpointContext) {
            return isAuthTurnstileRequired(ctx.path ?? "")
          },
          handler: createAuthMiddleware(async (ctx) => {
            const headers = headersFromUnknown(ctx.headers ?? ctx.request?.headers)
            if (await verifyAuthTurnstile(headers)) {
              return
            }
            throw APIError.fromStatus("FORBIDDEN", {
              message: HUMAN_VERIFICATION_FAILED_MESSAGE,
              code: "FORBIDDEN",
            })
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
