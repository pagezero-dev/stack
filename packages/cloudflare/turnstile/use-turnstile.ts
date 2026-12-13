import { useInView } from "motion/react"
import { useEffect, useRef } from "react"

export const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, options: { sitekey: string }) => string
      reset: (widgetId: string) => void
      remove: (widgetId: string) => void
    }
  }
}

let loadPromise: Promise<void> | undefined

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) {
    return Promise.resolve()
  }

  if (!loadPromise) {
    loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script")
      script.src = TURNSTILE_SCRIPT_SRC
      script.addEventListener("load", () => resolve(), { once: true })
      script.addEventListener(
        "error",
        () => {
          loadPromise = undefined
          reject(new Error("Failed to load Cloudflare Turnstile"))
        },
        { once: true },
      )
      document.body.appendChild(script)
    })
  }

  return loadPromise
}

export function resetTurnstileScriptState() {
  loadPromise = undefined
}

interface UseTurnstileOptions {
  siteKey: string
  resetAfter?: boolean
}

export function useTurnstile({ siteKey, resetAfter = false }: UseTurnstileOptions) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)
  const wasResetAfterRef = useRef(resetAfter)
  const isInView = useInView(containerRef, { once: true, margin: "-80px" })

  useEffect(() => {
    if (!isInView) {
      return
    }

    const container = containerRef.current
    if (!container) {
      return
    }

    let cancelled = false
    let widgetId: string | undefined

    void loadTurnstileScript().then(
      () => {
        if (cancelled || !window.turnstile) {
          return
        }

        widgetId = window.turnstile.render(container, { sitekey: siteKey })
        widgetIdRef.current = widgetId
      },
      () => {
        // Leave the widget unrendered if the script fails to load.
      },
    )

    return () => {
      cancelled = true
      widgetIdRef.current = null
      if (widgetId) {
        window.turnstile?.remove(widgetId)
      }
    }
  }, [siteKey, isInView])

  useEffect(() => {
    if (wasResetAfterRef.current && !resetAfter && widgetIdRef.current) {
      window.turnstile?.reset(widgetIdRef.current)
    }
    wasResetAfterRef.current = resetAfter
  }, [resetAfter])

  return { containerRef }
}
