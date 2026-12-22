import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resetForTests } from '../src/host/store.js'

const { mockSpawn, children } = vi.hoisted(() => ({
  mockSpawn: vi.fn(),
  children: [] as FakeChild[],
}))

class FakeChild extends EventEmitter {
  stdout = null
  stderr = null
  kill = vi.fn()
}

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: (...args: Array<unknown>) => mockSpawn(...args) }
})

import { apply as applyTunnel, inject } from '../src/host/tunnel.ts'

/** Services a real host provides; Cordis throws when a fiber reads one it did not inject. */
const HOST_SERVICES = ['webServer', 'webApp', 'connection', 'maestroNotifier']

function apply(ctx: any): void {
  applyTunnel(new Proxy(ctx, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && HOST_SERVICES.includes(prop) && !inject.includes(prop)) {
        throw new Error(`cannot get property "${prop}" without inject`)
      }
      return Reflect.get(target, prop, receiver)
    },
  }))
}

const TUNNEL_ID = 'a6a31b92-1111-2222-3333-444455556666'
const NAMED = {
  id: TUNNEL_ID,
  credentialsFile: '/tmp/test-cred.json',
  hostname: 'test.example.com',
}

async function seedSettings(tunnel: Record<string, unknown>, runtime: Record<string, unknown> = {}) {
  const dir = join(process.env.DSH_HOME!, 'dsh-maestro-remote')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'settings.json'), JSON.stringify({ version: 1, domains: { tunnel } }), 'utf8')
  await writeFile(join(dir, 'runtime.json'), JSON.stringify(runtime), 'utf8')
  resetForTests()
}

describe('tunnel apply() self-healing', () => {
  let dshHome: string
  let realDshHome: string | undefined
  let provided: any
  let ctx: any
  let notifierSend: ReturnType<typeof vi.fn>
  let advertisedBase: string
  let emitEntries: boolean
  const TOKEN = 's3cr3t-token-123'

  beforeEach(async () => {
    realDshHome = process.env.DSH_HOME
    dshHome = await mkdtemp(join(tmpdir(), 'dsh-watchdog-'))
    process.env.DSH_HOME = dshHome
    delete (globalThis as unknown as Record<string, unknown>).__maestroTunnelNotified
    children.length = 0
    mockSpawn.mockReset()
    mockSpawn.mockImplementation(() => {
      const child = new FakeChild()
      children.push(child)
      return child
    })
    provided = undefined
    notifierSend = vi.fn(async () => ({ sent: true }))
    advertisedBase = 'https://test.example.com/'
    emitEntries = true
    const webApp = { getAdvertisedUrl: () => advertisedBase }
    ctx = {
      effect: (fn: (...args: Array<unknown>) => unknown) => {
        fn('maestro-tunnel')
        return () => {}
      },
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      get: (name: string) => {
        if (name === 'maestroNotifier') return { send: notifierSend }
        if (name === 'webApp') return webApp
        return undefined
      },
      provide: (_name: string, value: unknown) => {
        provided = value
      },
      webServer: { port: 3099 },
      webApp,
      emit: (_subject: unknown, event: string, base: string, entries: Array<{ label: string; url: string; open?: boolean }>) => {
        if (event === 'webserver/entry-url' && emitEntries) {
          entries.push({ label: 'dsh web', url: `${base}?token=${TOKEN}`, open: true })
        }
      },
    }
  })

  afterEach(async () => {
    vi.useRealTimers()
    if (realDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = realDshHome
    await rm(dshHome, { recursive: true, force: true })
    resetForTests()
  })

  it('restarts the tunnel after the child dies unexpectedly', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(provided.status().running).toBe(true)

    vi.useFakeTimers()
    children[0].emit('exit', 1)
    expect(provided.status().running).toBe(false)

    await vi.advanceTimersByTimeAsync(5_000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(mockSpawn).toHaveBeenCalledTimes(2))
    expect(provided.status().running).toBe(true)
  })

  it('does not restart after an explicit stop', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()
    expect(mockSpawn).toHaveBeenCalledTimes(1)

    vi.useFakeTimers()
    children[0].emit('exit', 1)
    await provided.stop()

    await vi.advanceTimersByTimeAsync(300_000)
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(provided.status().running).toBe(false)
  })

  it('retries a boot-time start failure', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    mockSpawn.mockImplementationOnce(() => {
      throw new Error('spawn ENOENT')
    })
    vi.useFakeTimers()
    apply(ctx)
    await provided.initialReady()
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(provided.status().running).toBe(false)

    await vi.advanceTimersByTimeAsync(5_000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(mockSpawn).toHaveBeenCalledTimes(2))
    expect(provided.status().running).toBe(true)
  })

  it('kills the child when the start fails after the spawn', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    ctx.emit = () => {}
    ctx.logger.warn = vi.fn(() => { throw new Error('late failure') })
    apply(ctx)
    await provided.initialReady()

    expect(provided.status()).toMatchObject({ running: false, phase: 'error' })
    expect(children).toHaveLength(1)
    expect(children[0].kill).toHaveBeenCalledTimes(1)
    await provided.stop()
  })

  it('spawns nothing when stopped while the start is still reading its config', async () => {
    await seedSettings(NAMED)
    apply(ctx)
    await provided.initialReady()
    const starting = provided.start()
    await provided.stop()
    await starting

    expect(mockSpawn).not.toHaveBeenCalled()
    expect(provided.status()).toMatchObject({ running: false, phase: 'idle' })
  })

  it('waits for the plugin tree before restoring the tunnel', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    let settle = () => {}
    const settled = new Promise<void>((resolve) => { settle = resolve })
    const get = ctx.get
    ctx.get = (name: string) => (name === 'loader' ? { await: () => settled } : get(name))
    apply(ctx)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mockSpawn).not.toHaveBeenCalled()

    settle()
    await provided.initialReady()
    expect(mockSpawn).toHaveBeenCalledTimes(1)
  })

  it('loads a legacy tunnel domain and starts the named tunnel on the webserver port', async () => {
    await seedSettings(
      { mode: 'quick', lanPort: 3080, pinSessionTtlHours: 24, ...NAMED },
      { lastTunnelRunning: true },
    )
    apply(ctx)
    await provided.initialReady()

    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(provided.status()).toMatchObject({
      running: true,
      phase: 'ready',
      publicUrl: 'https://test.example.com',
    })
    const config = await readFile(join(dshHome, 'dsh-maestro-remote', 'cloudflared-config.yml'), 'utf8')
    expect(config).toContain('service: http://127.0.0.1:3099')

    const raw = JSON.parse(await readFile(join(dshHome, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(raw.domains.tunnel).toMatchObject({
      mode: 'quick',
      lanPort: 3080,
      pinSessionTtlHours: 24,
      ...NAMED,
    })
  })
})

describe('tunnel apply() login notification', () => {
  let dshHome: string
  let realDshHome: string | undefined
  let provided: any
  let ctx: any
  let notifierSend: ReturnType<typeof vi.fn>
  let advertisedBase: string
  let emitEntries: boolean
  const TOKEN = 's3cr3t-token-123'

  beforeEach(async () => {
    realDshHome = process.env.DSH_HOME
    dshHome = await mkdtemp(join(tmpdir(), 'dsh-notify-'))
    process.env.DSH_HOME = dshHome
    delete (globalThis as unknown as Record<string, unknown>).__maestroTunnelNotified
    children.length = 0
    mockSpawn.mockReset()
    mockSpawn.mockImplementation(() => {
      const child = new FakeChild()
      children.push(child)
      return child
    })
    provided = undefined
    notifierSend = vi.fn(async () => ({ sent: true }))
    advertisedBase = 'https://test.example.com/'
    emitEntries = true
    const webApp = { getAdvertisedUrl: () => advertisedBase }
    ctx = {
      effect: (fn: (...args: Array<unknown>) => unknown) => {
        fn('maestro-tunnel')
        return () => {}
      },
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      get: (name: string) => {
        if (name === 'maestroNotifier') return { send: notifierSend }
        if (name === 'webApp') return webApp
        return undefined
      },
      provide: (_name: string, value: unknown) => {
        provided = value
      },
      webServer: { port: 3099 },
      webApp,
      emit: (_subject: unknown, event: string, base: string, entries: Array<{ label: string; url: string; open?: boolean }>) => {
        if (event === 'webserver/entry-url' && emitEntries) {
          entries.push({ label: 'dsh web', url: `${base}?token=${TOKEN}`, open: true })
        }
      },
    }
  })

  afterEach(async () => {
    vi.useRealTimers()
    if (realDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = realDshHome
    await rm(dshHome, { recursive: true, force: true })
    resetForTests()
  })

  it('calls the notifier once on a settled start and leaks the token nowhere', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()

    await vi.waitFor(() => expect(notifierSend).toHaveBeenCalledTimes(1))
    expect(notifierSend).toHaveBeenCalledWith('telegram', undefined, {
      text: expect.stringContaining(`<code>https://test.example.com/?token=${TOKEN}</code>`),
    })
    expect(provided.status().configWarning).toBeUndefined()

    const logged = JSON.stringify([
      ...ctx.logger.info.mock.calls,
      ...ctx.logger.warn.mock.calls,
    ])
    expect(logged).not.toContain('token=')
    expect(logged).not.toContain(TOKEN)
    for (const file of ['settings.json', 'runtime.json']) {
      const content = await readFile(join(dshHome, 'dsh-maestro-remote', file), 'utf8')
      expect(content, file).not.toContain('token=')
      expect(content, file).not.toContain(TOKEN)
    }
  })

  it('deduplicates a manual Start right after the boot restore', async () => {
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()
    await vi.waitFor(() => expect(notifierSend).toHaveBeenCalledTimes(1))

    await provided.stop()
    await provided.start()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(notifierSend).toHaveBeenCalledTimes(1)
  })

  it('sends the error text on a failed start', async () => {
    await seedSettings({ hostname: 'test.example.com' })
    apply(ctx)
    await provided.initialReady()
    const status = await provided.start()

    expect(status.phase).toBe('error')
    await vi.waitFor(() => expect(notifierSend).toHaveBeenCalledTimes(1))
    const escaped = String(status.errorMessage)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
    expect(notifierSend).toHaveBeenCalledWith('telegram', undefined, {
      text: `<b>🚀 DSH Web is Ready</b>\n⚠️ Tunnel: ${escaped}`.replace('⚠️ Tunnel:', '<b>⚠️ Tunnel:</b>'),
    })
  })

  it('sets configWarning when the advertised URL is the loopback origin', async () => {
    advertisedBase = 'http://127.0.0.1:3082/'
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()

    const warning = provided.status().configWarning
    expect(warning).toContain('web-runtime.publicUrl')
    expect(warning).toContain('connection.trustedHosts')
    expect(warning).toContain('test.example.com')
    expect(ctx.logger.warn).toHaveBeenCalledWith(warning)

    await vi.waitFor(() => expect(notifierSend).toHaveBeenCalledTimes(1))
    const text = (notifierSend.mock.calls[0]?.[2] as { text: string }).text
    expect(text).not.toContain('127.0.0.1:3082')
    expect(text).not.toContain(TOKEN)
    expect(text).toContain('Login link unavailable')
    expect(text).toContain('web-runtime.publicUrl')
  })

  it('sets configWarning when no token entry exists and sends the linkless message', async () => {
    emitEntries = false
    await seedSettings(NAMED, { lastTunnelRunning: true })
    apply(ctx)
    await provided.initialReady()

    expect(provided.status().configWarning).toBeDefined()
    await vi.waitFor(() => expect(notifierSend).toHaveBeenCalledTimes(1))
    expect(notifierSend).toHaveBeenCalledWith('telegram', undefined, {
      text: expect.stringContaining('Login link unavailable'),
    })
  })
})
