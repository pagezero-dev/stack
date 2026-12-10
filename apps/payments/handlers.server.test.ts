import { Database } from "bun:sqlite"
import fs from "node:fs"

import { drizzle } from "drizzle-orm/bun-sqlite"
import type { DrizzleD1Database } from "drizzle-orm/d1"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { grantUserRole, hasUserRole } from "@/auth/roles.server"
import { getUserByEmail } from "@/auth/user.server"
import { getMainDb } from "@/db/main"
import * as schema from "@/db/main/schema"
import { user } from "@/db/main/schema"
import {
  sendAccessFailureEmail,
  sendAccessGrantedEmail,
  sendAccessRevokedEmail,
} from "@/email/templates.server"

import { onPaymentRefunded, onPaymentRevoked, onPaymentSuccess } from "./handlers.server"
import type { PaymentsConfig } from "./types"

type PaymentSuccessEvent = Parameters<typeof onPaymentSuccess>[0]
type PaymentRevokedEvent = Parameters<typeof onPaymentRevoked>[0]
type PaymentRefundedEvent = Parameters<typeof onPaymentRefunded>[0]

function paymentSuccessEvent(
  type: PaymentSuccessEvent["type"],
  data: { product_id: string; customer: { email: string } },
): PaymentSuccessEvent {
  return {
    type,
    timestamp: new Date().toISOString(),
    api_version: "2026-10",
    data,
  } as unknown as PaymentSuccessEvent
}

function paymentRevokedEvent(
  type: PaymentRevokedEvent["type"],
  data: { product_id: string; customer: { email: string } },
): PaymentRevokedEvent {
  return {
    type,
    timestamp: new Date().toISOString(),
    api_version: "2026-10",
    data,
  } as unknown as PaymentRevokedEvent
}

interface PaymentRefundedEventData {
  product_id: string
  customer: { email: string }
  subscription_id?: string | null
  status?: "draft" | "pending" | "paid" | "refunded" | "partially_refunded" | "void"
  refunded_amount?: number
  refunded_tax_amount?: number
  total_amount?: number
}

function paymentRefundedEvent(data: PaymentRefundedEventData): PaymentRefundedEvent {
  return {
    type: "order.refunded",
    timestamp: new Date().toISOString(),
    api_version: "2026-10",
    data,
  } as unknown as PaymentRefundedEvent
}

vi.mock("@/db/main", () => ({
  getMainDb: vi.fn(),
}))

vi.mock("@/email/templates.server")

vi.mock("@/config", () => ({
  default: {
    payments: {
      products: {
        pro: {
          name: "Pro",
          userRoleToGrant: "premium",
          polarProductId: "pro-preview-product-id",
        },
      },
    },
  } satisfies PaymentsConfig,
}))

describe("payment handlers", () => {
  const sqlite = new Database(":memory:")
  const db = drizzle(sqlite, { schema }) as unknown as DrizzleD1Database<typeof schema>
  const existingUserId = "user-1"

  beforeAll(async () => {
    const migrationSql = fs.readFileSync("./packages/db/main/schema.sql", "utf-8")
    sqlite.exec(migrationSql)
  })

  afterAll(() => {
    sqlite.close()
  })

  beforeEach(async () => {
    vi.mocked(getMainDb).mockReturnValue(db as ReturnType<typeof getMainDb>)
    vi.clearAllMocks()

    sqlite.exec("PRAGMA foreign_keys = OFF")
    await db.delete(user)
    sqlite.exec("PRAGMA foreign_keys = ON")

    const now = new Date()
    await db.insert(user).values([
      {
        id: existingUserId,
        name: "existing@example.com",
        email: "existing@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
        role: "user",
      },
    ])
  })

  describe.each(["order.paid", "subscription.active"] as const)("on '%s' event", (eventType) => {
    it("grants access to a new user", async () => {
      await onPaymentSuccess(
        paymentSuccessEvent(eventType, {
          product_id: "pro-preview-product-id",
          customer: { email: "new@example.com" },
        }),
      )

      const created = await getUserByEmail("new@example.com")
      if (!created) {
        throw new Error("User not found")
      }
      expect(await hasUserRole(created.id, "premium")).toBe(true)
      expect(sendAccessGrantedEmail).toHaveBeenCalledWith({
        to: "new@example.com",
        productName: "Pro",
      })
    })

    it("grants access to an existing user", async () => {
      expect(await hasUserRole(existingUserId, "premium")).toBe(false)
      await onPaymentSuccess(
        paymentSuccessEvent(eventType, {
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(true)
      expect(sendAccessGrantedEmail).toHaveBeenCalledWith({
        to: "existing@example.com",
        productName: "Pro",
      })
    })

    it("is a no-op when user already has access", async () => {
      await grantUserRole(existingUserId, "premium")

      await onPaymentSuccess(
        paymentSuccessEvent(eventType, {
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
        }),
      )

      expect(sendAccessGrantedEmail).not.toHaveBeenCalled()
    })

    it("sends failure email when product is not found", async () => {
      await onPaymentSuccess(
        paymentSuccessEvent(eventType, {
          product_id: "not-found-product-id",
          customer: { email: "existing@example.com" },
        }),
      )

      expect(sendAccessFailureEmail).toHaveBeenCalledWith({
        to: "existing@example.com",
      })
    })
  })

  describe("on 'subscription.revoked' event", () => {
    it("revokes user access", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRevoked(
        paymentRevokedEvent("subscription.revoked", {
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(false)
      expect(sendAccessRevokedEmail).toHaveBeenCalledWith({
        to: "existing@example.com",
        productName: "Pro",
      })
    })

    it("is a no-op when user is not found", async () => {
      await onPaymentRevoked(
        paymentRevokedEvent("subscription.revoked", {
          product_id: "pro-preview-product-id",
          customer: { email: "not-found@example.com" },
        }),
      )

      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })

    it("is a no-op when product is not found", async () => {
      await onPaymentRevoked(
        paymentRevokedEvent("subscription.revoked", {
          product_id: "not-found-product-id",
          customer: { email: "existing@example.com" },
        }),
      )

      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })
  })

  describe("on 'order.refunded' event", () => {
    it("revokes user access for a fully refunded one-time purchase", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: null,
          status: "refunded",
          refunded_amount: 1000,
          total_amount: 1000,
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(false)
      expect(sendAccessRevokedEmail).toHaveBeenCalledWith({
        to: "existing@example.com",
        productName: "Pro",
      })
    })

    it("revokes user access when a one-time refund amount covers the order", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: null,
          status: "paid",
          refunded_amount: 9000,
          refunded_tax_amount: 720,
          total_amount: 9720,
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(false)
      expect(sendAccessRevokedEmail).toHaveBeenCalledWith({
        to: "existing@example.com",
        productName: "Pro",
      })
    })

    it("does not revoke when the pre-tax refund does not cover tax", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: null,
          status: "paid",
          refunded_amount: 9000,
          refunded_tax_amount: 0,
          total_amount: 9720,
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(true)
      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })

    it("does not revoke or email for a partial one-time refund", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: null,
          status: "partially_refunded",
          refunded_amount: 200,
          total_amount: 1000,
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(true)
      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })

    it("does not revoke or email for a fully refunded subscription invoice", async () => {
      await grantUserRole(existingUserId, "premium")
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: "sub_123",
          status: "refunded",
          refunded_amount: 1000,
          total_amount: 1000,
        }),
      )

      expect(await hasUserRole(existingUserId, "premium")).toBe(true)
      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })

    it("is a no-op when user is not found", async () => {
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "pro-preview-product-id",
          customer: { email: "not-found@example.com" },
          subscription_id: null,
          status: "refunded",
          refunded_amount: 1000,
          total_amount: 1000,
        }),
      )

      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })

    it("is a no-op when product is not found", async () => {
      await onPaymentRefunded(
        paymentRefundedEvent({
          product_id: "not-found-product-id",
          customer: { email: "existing@example.com" },
          subscription_id: null,
          status: "refunded",
          refunded_amount: 1000,
          total_amount: 1000,
        }),
      )

      expect(sendAccessRevokedEmail).not.toHaveBeenCalled()
    })
  })
})
