import type { HookEndpointContext } from "better-auth"
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { validateTurnstile } from "@/cloudflare/turnstile"

import {
  TURNSTILE_RESPONSE_HEADER,
  createAuthTurnstilePlugin,
  headersWithTurnstileToken,
  isAuthTurnstileRequired,
  verifyAuthTurnstile,
} from "./turnstile.server"

vi.mock("@/cloudflare/turnstile", () => ({
  validateTurnstile: vi.fn(),
}))

function headers(init?: Record<string, string>) {
  return new Headers(init)
}

describe("isAuthTurnstileRequired", () => {
  it("requires Turnstile for public email-OTP send and sign-in paths", () => {
    expect(isAuthTurnstileRequired("/email-otp/send-verification-otp")).toBe(true)
    expect(isAuthTurnstileRequired("/sign-in/email-otp")).toBe(true)
    expect(isAuthTurnstileRequired("/email-otp/verify-email")).toBe(true)
    expect(isAuthTurnstileRequired("/email-otp/request-password-reset")).toBe(true)
    expect(isAuthTurnstileRequired("/forget-password/email-otp")).toBe(true)
  })

  it("skips Polar webhook, checkout, portal, and session paths", () => {
    expect(isAuthTurnstileRequired("/polar/webhooks")).toBe(false)
    expect(isAuthTurnstileRequired("/checkout")).toBe(false)
    expect(isAuthTurnstileRequired("/customer/portal")).toBe(false)
    expect(isAuthTurnstileRequired("/get-session")).toBe(false)
  })
})

describe("headersWithTurnstileToken", () => {
  it("copies the form token onto the request headers", () => {
    const next = headersWithTurnstileToken(headers({ cookie: "session=1" }), "widget-token")

    expect(next.get(TURNSTILE_RESPONSE_HEADER)).toBe("widget-token")
    expect(next.get("cookie")).toBe("session=1")
  })

  it("leaves headers unchanged when the token is missing", () => {
    const next = headersWithTurnstileToken(headers({ cookie: "session=1" }))

    expect(next.get(TURNSTILE_RESPONSE_HEADER)).toBeNull()
  })
})

describe("verifyAuthTurnstile", () => {
  beforeEach(() => {
    env.CLOUDFLARE_TURNSTILE_SECRET_KEY = "test-secret"
    vi.mocked(validateTurnstile).mockResolvedValue(true)
  })

  it("allows when the Turnstile secret is unset", async () => {
    env.CLOUDFLARE_TURNSTILE_SECRET_KEY = ""

    await expect(verifyAuthTurnstile(headers())).resolves.toBe(true)
    expect(validateTurnstile).not.toHaveBeenCalled()
  })

  it("allows when the Turnstile secret is missing", async () => {
    Reflect.deleteProperty(env, "CLOUDFLARE_TURNSTILE_SECRET_KEY")

    await expect(verifyAuthTurnstile(headers())).resolves.toBe(true)
    expect(validateTurnstile).not.toHaveBeenCalled()
  })

  it("rejects a missing token when the secret is set", async () => {
    vi.mocked(validateTurnstile).mockResolvedValue(false)

    await expect(verifyAuthTurnstile(headers())).resolves.toBe(false)
    expect(validateTurnstile).toHaveBeenCalledWith({
      secret: "test-secret",
      token: undefined,
      ip: null,
    })
  })

  it("rejects an invalid token", async () => {
    vi.mocked(validateTurnstile).mockResolvedValue(false)

    await expect(
      verifyAuthTurnstile(
        headers({
          "cf-turnstile-response": "invalid-token",
          "CF-Connecting-IP": "1.2.3.4",
        }),
      ),
    ).resolves.toBe(false)
    expect(validateTurnstile).toHaveBeenCalledWith({
      secret: "test-secret",
      token: "invalid-token",
      ip: "1.2.3.4",
    })
  })

  it("allows a valid token", async () => {
    await expect(
      verifyAuthTurnstile(
        headers({
          "cf-turnstile-response": "valid-token",
          "CF-Connecting-IP": "203.0.113.9",
        }),
      ),
    ).resolves.toBe(true)
    expect(validateTurnstile).toHaveBeenCalledWith({
      secret: "test-secret",
      token: "valid-token",
      ip: "203.0.113.9",
    })
  })

  it("reads the token from the x-turnstile-token fallback header", async () => {
    await expect(
      verifyAuthTurnstile(headers({ "x-turnstile-token": "fallback-token" })),
    ).resolves.toBe(true)
    expect(validateTurnstile).toHaveBeenCalledWith({
      secret: "test-secret",
      token: "fallback-token",
      ip: null,
    })
  })

  it("fails closed when siteverify throws", async () => {
    vi.mocked(validateTurnstile).mockRejectedValue(new Error("network down"))

    await expect(verifyAuthTurnstile(headers({ "cf-turnstile-response": "token" }))).resolves.toBe(
      false,
    )
  })
})

describe("createAuthTurnstilePlugin", () => {
  const plugin = createAuthTurnstilePlugin()
  const hook = plugin.hooks.before[0]

  function matches(path: string) {
    return hook.matcher({ path } as HookEndpointContext)
  }

  it("matches protected email-OTP paths and skips Polar/GET session paths", () => {
    expect(matches("/email-otp/send-verification-otp")).toBe(true)
    expect(matches("/sign-in/email-otp")).toBe(true)
    expect(matches("/polar/webhooks")).toBe(false)
    expect(matches("/checkout")).toBe(false)
    expect(matches("/get-session")).toBe(false)
  })
})
