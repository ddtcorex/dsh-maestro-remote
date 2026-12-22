/** One entry contributed to `webserver/entry-url`, per the host contract. */
export interface Entry {
  label: string
  url: string
  open?: boolean
}

/**
 * Pick the native launch-token entry: same origin and pathname as `baseUrl`,
 * carrying exactly one non-empty `token` query parameter. Anything else —
 * another host, another path, zero or multiple tokens, an empty token — is not
 * the login link and is rejected rather than guessed at.
 */
export function findTokenLoginUrl(baseUrl: string, entries: ReadonlyArray<Entry>): string | undefined {
  let base: URL
  try {
    base = new URL(baseUrl)
  } catch {
    return undefined
  }
  for (const candidate of entries) {
    let url: URL
    try {
      url = new URL(candidate.url)
    } catch {
      continue
    }
    if (url.origin !== base.origin || url.pathname !== base.pathname) continue
    const tokens = url.searchParams.getAll('token')
    if (tokens.length === 1 && Boolean(tokens[0])) return candidate.url
  }
  return undefined
}
