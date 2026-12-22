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

import { apply } from '../src/host/tunnel.ts'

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

  beforeEach(async () => {
    realDshHome = process.env.DSH_HOME
    dshHome = await mkdtemp(join(tmpdir(), 'dsh-watchdog-'))
    process.env.DSH_HOME = dshHome
    children.length = 0
    mockSpawn.mockReset()
    mockSpawn.mockImplementation(() => {
      const child = new FakeChild()
      children.push(child)
      return child
    })
    provided = undefined
    ctx = {
      effect: (fn: (...args: Array<unknown>) => unknown) => {
        fn('maestro-tunnel')
        return () => {}
      },
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      get: () => undefined,
      provide: (_name: string, value: unknown) => {
        provided = value
      },
      webServer: { port: 3099 },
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
