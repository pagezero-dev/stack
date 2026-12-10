export const NEWSLETTER_TOKEN_SALT = "newsletter-confirm"

export function buildConfirmUrl(baseUrl: string, token: string) {
  const url = new URL("/newsletter/confirm", baseUrl)
  url.searchParams.set("token", token)
  return url.toString()
}
