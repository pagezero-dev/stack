import type { webhooks } from "@polar-sh/sdk/2026-10"

import { grantUserRole, hasUserRole, revokeUserRole } from "@/auth/roles.server"
import { getOrCreateUserByEmail, getUserByEmail } from "@/auth/user.server"
import config from "@/config"
import {
  sendAccessFailureEmail,
  sendAccessGrantedEmail,
  sendAccessRevokedEmail,
} from "@/email/templates.server"

type PaymentSuccessEvent =
  | webhooks.WebhookOrderPaidPayload
  | webhooks.WebhookSubscriptionActivePayload
type PaymentRevokedEvent =
  | webhooks.WebhookOrderRefundedPayload
  | webhooks.WebhookSubscriptionRevokedPayload

function getProductConfig(productId: string | null | undefined) {
  if (!productId) {
    return undefined
  }

  return Object.values(config.payments.products).find(
    (product) => product.polarProductId === productId,
  )
}

export async function onPaymentSuccess(event: PaymentSuccessEvent) {
  const email = event.data.customer.email
  if (!email) {
    throw new Error("Customer email not found")
  }

  const productConfig = getProductConfig(event.data.product_id)
  if (!productConfig) {
    await sendAccessFailureEmail({ to: email })
    return
  }

  const user = await getOrCreateUserByEmail(email)
  const userRoleToGrant = productConfig.userRoleToGrant
  if (await hasUserRole(user.id, userRoleToGrant)) {
    return
  }

  await grantUserRole(user.id, userRoleToGrant)
  await sendAccessGrantedEmail({
    to: user.email,
    productName: productConfig.name,
  })
}

export async function onPaymentRevoked(event: PaymentRevokedEvent) {
  const email = event.data.customer.email
  if (!email) {
    throw new Error("Customer email not found")
  }

  const productConfig = getProductConfig(event.data.product_id)
  if (!productConfig) {
    return
  }

  const user = await getUserByEmail(email)
  if (!user) {
    return
  }

  await revokeUserRole(user.id, productConfig.userRoleToGrant)
  await sendAccessRevokedEmail({
    to: user.email,
    productName: productConfig.name,
  })
}

export async function onPaymentRefunded(event: webhooks.WebhookOrderRefundedPayload) {
  const { subscription_id, status, refunded_amount, refunded_tax_amount, total_amount } = event.data

  if (subscription_id) {
    return
  }

  const isFullyRefunded =
    status === "refunded" ||
    (status !== "partially_refunded" &&
      total_amount > 0 &&
      refunded_amount + refunded_tax_amount >= total_amount)

  if (!isFullyRefunded) {
    return
  }

  await onPaymentRevoked(event)
}
