import { notFound } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { symmetricDecodeJWT } from "better-auth/crypto"
import { env } from "cloudflare:workers"
import { Resend } from "resend"
import { z } from "zod"

import { parseFormData } from "@/form"

import { NEWSLETTER_TOKEN_SALT } from "../newsletter.server"

interface NewsletterConfirmJwtPayload {
  email: string
}

export const confirmFormSchema = z.object({
  token: z.string(),
})

async function readConfirmPayload(token: string) {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is not set")
  }

  const payload = await symmetricDecodeJWT<NewsletterConfirmJwtPayload>(
    token,
    env.BETTER_AUTH_SECRET,
    NEWSLETTER_TOKEN_SALT,
  )
  if (!payload?.email) {
    return null
  }

  return payload
}

export const getConfirmPageData = createServerFn({ method: "GET" })
  .validator((data) => {
    try {
      return confirmFormSchema.parse(data)
    } catch {
      throw notFound()
    }
  })
  .handler(async ({ data }) => {
    const payload = await readConfirmPayload(data.token)

    if (!payload) {
      throw notFound()
    }

    return {
      email: payload.email,
      token: data.token,
    }
  })

export const confirmFormAction = createServerFn({ method: "POST" })
  .validator((data: FormData) => parseFormData(confirmFormSchema, data))
  .handler(async ({ data }) => {
    const payload = await readConfirmPayload(data.token)
    if (!payload) {
      throw new Error("Invalid confirmation link")
    }

    const { email } = payload

    if (!env.RESEND_API_KEY) {
      throw new Error("Newsletter signup is not configured")
    }

    if (!env.NEWSLETTER_SEGMENT_ID) {
      throw new Error("Newsletter segment is not configured")
    }

    const resend = new Resend(env.RESEND_API_KEY)
    const { error: createError } = await resend.contacts.create({
      email,
      unsubscribed: false,
    })

    if (createError) {
      const message = createError.message.toLowerCase()
      const isDuplicate =
        message.includes("already") || message.includes("duplicate") || message.includes("exists")
      if (!isDuplicate) {
        throw createError
      }
    }

    const { error: segmentError } = await resend.contacts.segments.add({
      email,
      segmentId: env.NEWSLETTER_SEGMENT_ID,
    })
    if (segmentError) {
      const message = segmentError.message.toLowerCase()
      const isBenign =
        message.includes("already") || message.includes("duplicate") || message.includes("exists")
      if (!isBenign) {
        throw segmentError
      }
    }

    return {
      success: "You're subscribed to the newsletter. Thank you.",
    }
  })
