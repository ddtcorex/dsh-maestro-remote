/** Provider-neutral notifier contract slice plus the tunnel-ready message this plugin owns. */

export interface NotifyDeliveryResult {
  sent: boolean
  reason?: 'not-configured' | 'request-failed' | 'unknown-provider'
}

/**
 * Structural view of the optional `maestroNotifier` service published by
 * `@ddtcorex/dsh-maestro-notifier`. Consumed via `ctx.get` so an absent
 * notifier plugin degrades to "no notifications" instead of blocking startup.
 */
export interface NotifierLike {
  send(providerId: string, target: Record<string, unknown> | undefined, message: { text: string }): Promise<NotifyDeliveryResult>
}

export interface NotifyDeps {
  status: () => { running: boolean; publicUrl?: string; phase: string; errorMessage?: string; configWarning?: string }
  loginUrl: () => string | undefined
  /** Optional notifier service; when absent the update is skipped entirely. May be a lazy provider to handle service registration order. */
  notifier?: NotifierLike | (() => NotifierLike | undefined)
  logger?: { info?: (...args: any[]) => void; warn?: (...args: any[]) => void }
  hostname?: string
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function tunnelReadyText(
  state: { running: boolean; publicUrl?: string; errorMessage?: string },
  loginUrl: string | undefined,
  hostname: string | undefined,
): string {
  const lines = ['<b>🚀 DSH Web is Ready</b>']
  if (state.running) {
    if (loginUrl !== undefined) {
      lines.push(`<b>🔗 Login:</b> <code>${escapeHtml(loginUrl)}</code>`)
    } else {
      if (state.publicUrl !== undefined) lines.push(`<b>🌐 Public URL:</b> ${escapeHtml(state.publicUrl)}`)
      lines.push(`<b>⚠️ Login link unavailable — set web-runtime.publicUrl and connection.trustedHosts for ${escapeHtml(hostname ?? '')}</b>`)
    }
  } else {
    lines.push(`<b>⚠️ Tunnel:</b> ${escapeHtml(state.errorMessage ?? 'not running')}`)
  }
  return lines.join('\n')
}

/**
 * Send one optional, protected tunnel-ready update. Never throws and never
 * logs the login URL or its token. Deduplicated per process within 60 s across
 * fiber reloads and boot-restore + manual Start pairs.
 */
export function notifyTunnelReady(deps: NotifyDeps): void {
  try {
    const g = globalThis as unknown as { __maestroTunnelNotified?: number }
    const now = Date.now()
    if (g.__maestroTunnelNotified !== undefined && now - g.__maestroTunnelNotified < 60_000) {
      deps.logger?.info?.('maestro-telegram: startup notification skipped (deduped)')
      return
    }
    g.__maestroTunnelNotified = now
    const raw = deps.notifier
    const notifier = typeof raw === 'function' ? (raw as () => NotifierLike | undefined)() : raw
    if (notifier === undefined) return
    const state = deps.status()
    const loginUrl = state.running ? deps.loginUrl() : undefined
    if (state.running && loginUrl === undefined) {
      deps.logger?.warn?.(
        `maestro-telegram: login link unavailable — set web-runtime.publicUrl and connection.trustedHosts for ${deps.hostname ?? ''}`,
      )
    }
    const text = tunnelReadyText(state, loginUrl, deps.hostname)
    Promise.resolve(notifier.send('telegram', undefined, { text }))
      .then((delivery) => {
        if (delivery.sent) deps.logger?.info?.('maestro-telegram: startup notification delivered')
        else if (delivery.reason === 'request-failed') deps.logger?.warn?.('maestro-telegram: startup notification failed')
      })
      .catch(() => deps.logger?.warn?.('maestro-telegram: startup notification failed'))
  } catch {
    deps.logger?.warn?.('maestro-telegram: startup notification failed')
  }
}
