import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyTunnelReady, type NotifyDeps } from '../src/host/startup-notify.ts'

const LINK = 'https://dsh.example.com/?token=s3cr3t-token-abc'
const TOKEN = 's3cr3t-token-abc'

beforeEach(() => {
  delete (globalThis as unknown as Record<string, unknown>).__maestroTunnelNotified
})

function makeDeps(overrides: Partial<NotifyDeps> = {}): NotifyDeps {
  return {
    status: () => ({ running: true, publicUrl: 'https://dsh.example.com', phase: 'ready' }),
    loginUrl: () => LINK,
    notifier: { send: vi.fn().mockResolvedValue({ sent: true }) },
    logger: { info: vi.fn(), warn: vi.fn() },
    hostname: 'dsh.example.com',
    ...overrides,
  }
}

const READY_WITH_LINK =
  '<b>🚀 DSH Web is Ready</b>\n<b>🔗 Login:</b> <code>https://dsh.example.com/?token=s3cr3t-token-abc</code>'
const READY_WITHOUT_LINK =
  '<b>🚀 DSH Web is Ready</b>\n<b>🌐 Public URL:</b> https://dsh.example.com\n<b>⚠️ Login link unavailable — set web-runtime.publicUrl and connection.trustedHosts for dsh.example.com</b>'
const ERROR_TEXT =
  '<b>🚀 DSH Web is Ready</b>\n<b>⚠️ Tunnel:</b> cloudflared failed'

describe('notifyTunnelReady', () => {
  it('sends the native token login link with no explicit target and never logs it', async () => {
    const deps = makeDeps()
    notifyTunnelReady(deps)

    expect(deps.notifier!.send).toHaveBeenCalledWith('telegram', undefined, { text: READY_WITH_LINK })
    await vi.waitFor(() => expect(deps.logger?.info).toHaveBeenCalledWith('maestro-telegram: startup notification delivered'))
    const logged = JSON.stringify([
      ...(deps.logger?.info as any).mock.calls,
      ...(deps.logger?.warn as any).mock.calls,
    ])
    expect(logged).not.toContain('token=')
    expect(logged).not.toContain(TOKEN)
  })

  it('sends the public URL and the profile hint when no token entry exists', () => {
    const deps = makeDeps({ loginUrl: () => undefined })
    notifyTunnelReady(deps)

    expect(deps.notifier!.send).toHaveBeenCalledWith('telegram', undefined, { text: READY_WITHOUT_LINK })
    expect(deps.logger?.warn).toHaveBeenCalledWith(expect.stringMatching(/login link unavailable/i))
  })

  it('sends the tunnel error when the start failed', () => {
    const deps = makeDeps({
      status: () => ({ running: false, phase: 'error', errorMessage: 'cloudflared failed' }),
      loginUrl: vi.fn(() => LINK),
    })
    notifyTunnelReady(deps)

    expect(deps.notifier!.send).toHaveBeenCalledWith('telegram', undefined, { text: ERROR_TEXT })
    expect(deps.loginUrl).not.toHaveBeenCalled()
  })

  it('HTML-escapes the link and the error message', () => {
    const deps = makeDeps({ loginUrl: () => 'https://dsh.example.com/?token=a&b=<x>' })
    notifyTunnelReady(deps)
    expect(deps.notifier!.send).toHaveBeenCalledWith(
      'telegram',
      undefined,
      { text: '<b>🚀 DSH Web is Ready</b>\n<b>🔗 Login:</b> <code>https://dsh.example.com/?token=a&amp;b=&lt;x&gt;</code>' },
    )
    delete (globalThis as unknown as Record<string, unknown>).__maestroTunnelNotified
    const failed = makeDeps({
      status: () => ({ running: false, phase: 'error', errorMessage: 'bad <host> & port' }),
      loginUrl: () => undefined,
    })
    notifyTunnelReady(failed)
    expect(failed.notifier!.send).toHaveBeenCalledWith(
      'telegram',
      undefined,
      { text: '<b>🚀 DSH Web is Ready</b>\n<b>⚠️ Tunnel:</b> bad &lt;host&gt; &amp; port' },
    )
  })

  it('logs a sanitized warning on request-failed delivery', async () => {
    const deps = makeDeps({ notifier: { send: vi.fn().mockResolvedValue({ sent: false, reason: 'request-failed' }) } })
    notifyTunnelReady(deps)
    await vi.waitFor(() => expect(deps.logger?.warn).toHaveBeenCalledWith('maestro-telegram: startup notification failed'))
    expect(deps.logger?.info).not.toHaveBeenCalled()
  })

  it('stays silent on a not-configured delivery result', async () => {
    const deps = makeDeps({ notifier: { send: vi.fn().mockResolvedValue({ sent: false, reason: 'not-configured' }) } })
    notifyTunnelReady(deps)
    await vi.waitFor(() => expect(deps.notifier!.send).toHaveBeenCalled())
    expect(deps.logger?.info).not.toHaveBeenCalled()
    expect(deps.logger?.warn).not.toHaveBeenCalled()
  })

  it('no-ops when the optional notifier service is absent', () => {
    const loginUrl = vi.fn(() => LINK)
    const deps = makeDeps({ notifier: undefined, loginUrl })
    notifyTunnelReady(deps)
    expect(loginUrl).not.toHaveBeenCalled()
    expect(deps.logger?.info).not.toHaveBeenCalled()
    expect(deps.logger?.warn).not.toHaveBeenCalled()
  })

  it('supports a lazy notifier provider', () => {
    const send = vi.fn().mockResolvedValue({ sent: true })
    const deps = makeDeps({ notifier: () => ({ send }) as any })
    notifyTunnelReady(deps)
    expect(send).toHaveBeenCalledWith('telegram', undefined, { text: READY_WITH_LINK })
  })

  it('dedupes a second call within 60s in the same process', () => {
    const send = vi.fn().mockResolvedValue({ sent: true })
    const deps1 = makeDeps({ notifier: { send } })
    const deps2 = makeDeps({ notifier: { send } })
    notifyTunnelReady(deps1)
    expect(send).toHaveBeenCalledTimes(1)
    notifyTunnelReady(deps2)
    expect(send).toHaveBeenCalledTimes(1)
    expect(deps2.logger?.info).toHaveBeenCalledWith('maestro-telegram: startup notification skipped (deduped)')
  })

  it('never throws when the notifier send rejects', async () => {
    const deps = makeDeps({
      notifier: { send: vi.fn().mockRejectedValue(new Error('network down')) },
    })
    expect(() => notifyTunnelReady(deps)).not.toThrow()
    await vi.waitFor(() => expect(deps.logger?.warn).toHaveBeenCalledWith('maestro-telegram: startup notification failed'))
  })
})
