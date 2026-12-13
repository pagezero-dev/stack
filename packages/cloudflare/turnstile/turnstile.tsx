import { useTurnstile } from "./use-turnstile"

interface TurnstileProps {
  siteKey: string
  /** When this goes from true to false (e.g. `isPending` after submit), the widget is reset for a fresh token. */
  resetAfter?: boolean
}

export function Turnstile({ siteKey, resetAfter }: TurnstileProps) {
  const { containerRef } = useTurnstile({ siteKey, resetAfter })

  return <div ref={containerRef} />
}

export type { TurnstileProps }
