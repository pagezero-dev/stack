import { checkout, polar, portal, webhooks } from "@polar-sh/better-auth"
import { createPolarCore } from "@polar-sh/sdk/2026-10"
import type { BetterAuthPlugin, HookEndpointContext } from "better-auth"
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api"
import { env } from "cloudflare:workers"

import config from "@/config"
import { getAppMode } from "@/core"
import { onPaymentRefunded, onPaymentRevoked, onPaymentSuccess } from "@/payments/handlers.server"

export const POLAR_NOT_CONFIGURED_MESSAGE =
  "Polar is not configured. Set POLAR_ACCESS_TOKEN to enable payments."

export const CHECKOUT_SLUG_REQUIRED_MESSAGE = "Checkout requires a valid product slug"
export const CHECKOUT_PRODUCTS_NOT_ALLOWED_MESSAGE =
  "Checkout does not accept Polar product IDs. Use a product slug."
export const CHECKOUT_SUCCESS_URL_NOT_ALLOWED_MESSAGE =
  "Checkout does not accept a client success_url"
export const CHECKOUT_RETURN_URL_NOT_ALLOWED_MESSAGE =
  "Checkout does not accept a client return_url"

function getPolarProducts() {
  return Object.entries(config.payments.products).map(([slug, product]) => ({
    productId: product.polarProductId,
    slug,
  }))
}

function normalizeAuthPath(path: string) {
  const normalized = path.replace(/\/+$/, "") || "/"
  return normalized.startsWith("/") ? normalized : `/${normalized}`
}

export function isPolarCheckoutPath(path: string) {
  return normalizeAuthPath(path) === "/checkout"
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value)
}

function hasOwn(body: Record<string, unknown>, key: string) {
  return Object.hasOwn(body, key)
}

/**
 * Restrict POST /checkout to the CheckoutButton contract: a configured slug
 * only. Polar's plugin would otherwise honor client success_url/return_url
 * (open redirect) and raw `products` Polar IDs (no allowlist).
 */
export function assertCheckoutRequest(body: unknown): void {
  if (!isRecord(body)) {
    throw new APIError("BAD_REQUEST", {
      message: CHECKOUT_SLUG_REQUIRED_MESSAGE,
    })
  }

  if (hasOwn(body, "products")) {
    throw new APIError("BAD_REQUEST", {
      message: CHECKOUT_PRODUCTS_NOT_ALLOWED_MESSAGE,
    })
  }

  if (hasOwn(body, "success_url")) {
    throw new APIError("BAD_REQUEST", {
      message: CHECKOUT_SUCCESS_URL_NOT_ALLOWED_MESSAGE,
    })
  }

  if (hasOwn(body, "return_url")) {
    throw new APIError("BAD_REQUEST", {
      message: CHECKOUT_RETURN_URL_NOT_ALLOWED_MESSAGE,
    })
  }

  const slug = body.slug
  if (typeof slug !== "string" || !(slug in config.payments.products)) {
    throw new APIError("BAD_REQUEST", {
      message: CHECKOUT_SLUG_REQUIRED_MESSAGE,
    })
  }
}

/**
 * Runs on Better Auth `/checkout` (HTTP `/api/auth/checkout`) before Polar's
 * checkout handler. Does not match Polar webhook or portal paths.
 */
export function createCheckoutGuardPlugin() {
  return {
    id: "polar-checkout-guard",
    hooks: {
      before: [
        {
          matcher(ctx: HookEndpointContext) {
            return isPolarCheckoutPath(ctx.path ?? "")
          },
          handler: createAuthMiddleware(async (ctx) => {
            assertCheckoutRequest(ctx.body)
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

function createPolarNotConfiguredPlugin() {
  return {
    id: "polar-not-configured",
    endpoints: {
      checkout: createAuthEndpoint("/checkout", { method: "POST" }, async () => {
        throw new APIError("BAD_REQUEST", {
          message: POLAR_NOT_CONFIGURED_MESSAGE,
        })
      }),
    },
  } satisfies BetterAuthPlugin
}

export function createPolarPlugins() {
  const accessToken = env.POLAR_ACCESS_TOKEN
  if (!accessToken) {
    return createPolarNotConfiguredPlugin()
  }

  const polarClient = createPolarCore({
    accessToken,
    environment: getAppMode() === "production" ? "production" : "sandbox",
  })

  const checkoutPlugin = checkout({
    products: getPolarProducts(),
    successUrl: "/payments/success?checkout_id={CHECKOUT_ID}",
    authenticatedUsersOnly: false,
  })
  const portalPlugin = portal()
  const webhookPlugin = env.POLAR_WEBHOOK_SECRET
    ? webhooks({
        secret: env.POLAR_WEBHOOK_SECRET,
        onOrderPaid: onPaymentSuccess,
        onSubscriptionActive: onPaymentSuccess,
        onOrderRefunded: onPaymentRefunded,
        onSubscriptionRevoked: onPaymentRevoked,
      })
    : null

  return polar({
    client: polarClient,
    createCustomerOnSignUp: false,
    use: webhookPlugin
      ? [checkoutPlugin, portalPlugin, webhookPlugin]
      : [checkoutPlugin, portalPlugin],
  })
}
