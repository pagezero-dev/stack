import { checkout, polar, portal, webhooks } from "@polar-sh/better-auth"
import { createPolarCore } from "@polar-sh/sdk/2026-10"
import type { BetterAuthPlugin } from "better-auth"
import { APIError, createAuthEndpoint } from "better-auth/api"
import { env } from "cloudflare:workers"

import config from "@/config"
import { getAppMode } from "@/core"
import { onPaymentRefunded, onPaymentRevoked, onPaymentSuccess } from "@/payments/handlers.server"

export const POLAR_NOT_CONFIGURED_MESSAGE =
  "Polar is not configured. Set POLAR_ACCESS_TOKEN to enable payments."

function getPolarProducts() {
  return Object.entries(config.payments.products).map(([slug, product]) => ({
    productId: product.polarProductId,
    slug,
  }))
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
