import { act, render, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Turnstile } from "./turnstile"
import { TURNSTILE_SCRIPT_SRC, resetTurnstileScriptState } from "./use-turnstile"

vi.mock("motion/react", () => ({
  useInView: vi.fn(() => true),
}))

import { useInView } from "motion/react"

function mockTurnstile() {
  const api = {
    render: vi.fn(() => "widget-1"),
    reset: vi.fn(),
    remove: vi.fn(),
  }
  window.turnstile = api
  return api
}

function turnstileScripts() {
  return document.querySelectorAll(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)
}

describe("<Turnstile />", () => {
  beforeEach(() => {
    resetTurnstileScriptState()
    delete window.turnstile
    turnstileScripts().forEach((script) => {
      script.remove()
    })
    vi.mocked(useInView).mockReturnValue(true)
  })

  it("renders the widget with the site key once the script is ready and in view", async () => {
    const api = mockTurnstile()

    render(<Turnstile siteKey="site-key" />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledWith(expect.any(HTMLElement), { sitekey: "site-key" })
    })
  })

  it("does not render until the placeholder is in view", async () => {
    const api = mockTurnstile()
    vi.mocked(useInView).mockReturnValue(false)

    const { rerender } = render(<Turnstile siteKey="site-key" />)

    await act(async () => {
      await Promise.resolve()
    })
    expect(api.render).not.toHaveBeenCalled()

    vi.mocked(useInView).mockReturnValue(true)
    rerender(<Turnstile siteKey="site-key" />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledTimes(1)
    })
  })

  it("does not reset while resetAfter is true", async () => {
    const api = mockTurnstile()
    const { rerender } = render(<Turnstile siteKey="site-key" resetAfter={false} />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledTimes(1)
    })

    rerender(<Turnstile siteKey="site-key" resetAfter={true} />)

    expect(api.reset).not.toHaveBeenCalled()
    expect(api.remove).not.toHaveBeenCalled()
    expect(api.render).toHaveBeenCalledTimes(1)
  })

  it("resets the widget when resetAfter goes from true to false", async () => {
    const api = mockTurnstile()
    const { rerender } = render(<Turnstile siteKey="site-key" resetAfter={false} />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledTimes(1)
    })

    rerender(<Turnstile siteKey="site-key" resetAfter={true} />)
    rerender(<Turnstile siteKey="site-key" resetAfter={false} />)

    expect(api.reset).toHaveBeenCalledWith("widget-1")
    expect(api.remove).not.toHaveBeenCalled()
    expect(api.render).toHaveBeenCalledTimes(1)
  })

  it("re-renders the widget when the site key changes", async () => {
    const api = mockTurnstile()
    api.render.mockReturnValueOnce("widget-1").mockReturnValueOnce("widget-2")

    const { rerender } = render(<Turnstile siteKey="site-key" />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledWith(expect.any(HTMLElement), { sitekey: "site-key" })
    })

    rerender(<Turnstile siteKey="other-key" />)

    await waitFor(() => {
      expect(api.remove).toHaveBeenCalledWith("widget-1")
      expect(api.render).toHaveBeenCalledWith(expect.any(HTMLElement), { sitekey: "other-key" })
    })
  })

  it("removes the widget on unmount", async () => {
    const api = mockTurnstile()
    const { unmount } = render(<Turnstile siteKey="site-key" />)

    await waitFor(() => {
      expect(api.render).toHaveBeenCalledTimes(1)
    })

    unmount()

    expect(api.remove).toHaveBeenCalledWith("widget-1")
  })

  it("loads the Turnstile script once for multiple widgets", async () => {
    let injectedScript: HTMLScriptElement | undefined
    const originalAppendChild = document.body.appendChild.bind(document.body)
    const appendChild = vi.spyOn(document.body, "appendChild").mockImplementation((node) => {
      // happy-dom throws if it tries to load Cloudflare's remote script.
      if (node instanceof HTMLScriptElement && node.src === TURNSTILE_SCRIPT_SRC) {
        injectedScript = node
        return node
      }
      return originalAppendChild(node)
    })

    try {
      render(
        <>
          <Turnstile siteKey="site-a" />
          <Turnstile siteKey="site-b" />
        </>,
      )

      expect(
        appendChild.mock.calls.filter(
          ([node]) => node instanceof HTMLScriptElement && node.src === TURNSTILE_SCRIPT_SRC,
        ),
      ).toHaveLength(1)

      const api = {
        render: vi.fn().mockReturnValueOnce("widget-a").mockReturnValueOnce("widget-b"),
        reset: vi.fn(),
        remove: vi.fn(),
      }
      window.turnstile = api
      injectedScript?.dispatchEvent(new Event("load"))

      await waitFor(() => {
        expect(api.render).toHaveBeenCalledTimes(2)
      })
    } finally {
      appendChild.mockRestore()
    }
  })
})
