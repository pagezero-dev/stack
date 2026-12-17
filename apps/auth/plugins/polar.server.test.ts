import type { HookEndpointContext } from "better-auth"
import { describe, expect, it } from "vitest"

import {
  CHECKOUT_PRODUCTS_NOT_ALLOWED_MESSAGE,
  CHECKOUT_RETURN_URL_NOT_ALLOWED_MESSAGE,
  CHECKOUT_SLUG_REQUIRED_MESSAGE,
  CHECKOUT_SUCCESS_URL_NOT_ALLOWED_MESSAGE,
  assertCheckoutRequest,
  createCheckoutGuardPlugin,
  isPolarCheckoutPath,
} from "./polar.server"

function thrownCheckoutError(body: unknown) {
  try {
    assertCheckoutRequest(body)
  } catch (error) {
    return error
  }
}

function badRequest(message: string) {
  return {
    status: "BAD_REQUEST",
    statusCode: 400,
    message,
  }
}

describe("isPolarCheckoutPath", () => {
  it("matches Better Auth checkout and skips Polar webhook, portal, and session paths", () => {
    expect(isPolarCheckoutPath("/checkout")).toBe(true)
    expect(isPolarCheckoutPath("/checkout/")).toBe(true)
    expect(isPolarCheckoutPath("/polar/webhooks")).toBe(false)
    expect(isPolarCheckoutPath("/customer/portal")).toBe(false)
    expect(isPolarCheckoutPath("/get-session")).toBe(false)
    expect(isPolarCheckoutPath("/email-otp/send-verification-otp")).toBe(false)
  })
})

describe("assertCheckoutRequest", () => {
  it("allows configured product slugs", () => {
    expect(() => assertCheckoutRequest({ slug: "premium" })).not.toThrow()
    expect(() => assertCheckoutRequest({ slug: "elite" })).not.toThrow()
  })

  it("rejects a missing slug", () => {
    expect(thrownCheckoutError({})).toMatchObject(badRequest(CHECKOUT_SLUG_REQUIRED_MESSAGE))
  })

  it("rejects raw Polar product IDs", () => {
    expect(thrownCheckoutError({ products: ["any-uuid"] })).toMatchObject(
      badRequest(CHECKOUT_PRODUCTS_NOT_ALLOWED_MESSAGE),
    )
  })

  it("rejects a client success_url", () => {
    expect(thrownCheckoutError({ slug: "premium", success_url: "https://evil.com" })).toMatchObject(
      badRequest(CHECKOUT_SUCCESS_URL_NOT_ALLOWED_MESSAGE),
    )
  })

  it("rejects a client return_url", () => {
    expect(thrownCheckoutError({ slug: "premium", return_url: "https://evil.com" })).toMatchObject(
      badRequest(CHECKOUT_RETURN_URL_NOT_ALLOWED_MESSAGE),
    )
  })

  it("rejects an unknown slug", () => {
    expect(thrownCheckoutError({ slug: "not-a-product" })).toMatchObject(
      badRequest(CHECKOUT_SLUG_REQUIRED_MESSAGE),
    )
  })

  it("rejects inherited object property names as slugs", () => {
    expect(thrownCheckoutError({ slug: "constructor" })).toMatchObject(
      badRequest(CHECKOUT_SLUG_REQUIRED_MESSAGE),
    )
    expect(thrownCheckoutError({ slug: "toString" })).toMatchObject(
      badRequest(CHECKOUT_SLUG_REQUIRED_MESSAGE),
    )
  })
})

describe("createCheckoutGuardPlugin", () => {
  const plugin = createCheckoutGuardPlugin()
  const hook = plugin.hooks.before[0]

  function matches(path: string) {
    return hook.matcher({ path } as HookEndpointContext)
  }

  it("matches checkout and skips Polar webhook and session paths", () => {
    expect(matches("/checkout")).toBe(true)
    expect(matches("/polar/webhooks")).toBe(false)
    expect(matches("/get-session")).toBe(false)
  })
})
