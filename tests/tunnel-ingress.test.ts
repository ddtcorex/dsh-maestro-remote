import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { mockSpawn } = vi.hoisted(() => ({ mockSpawn: vi.fn() }))
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: (...args: Array<unknown>) => mockSpawn(...args) }
})

import { writeNamedTunnelConfig, apply } from '../src/host/tunnel.js'
import { resetForTests } from '../src/host/store.js'

describe('tunnel ingress single rule', () => {
  it('writes one ingress on the supplied port', async () => {
    const dshHome = mkdtempSync(join(tmpdir(), 'dsh-'))
    const p = await writeNamedTunnelConfig({
      dshHome,
      tunnelId: 'tid',
      credentialsFile: '/tmp/creds.json',
      hostname: 'h.example.com',
      port: 4321,
    })
    const c = readFileSync(p, 'utf8')
    expect(c).toContain('service: http://127.0.0.1:4321')
    expect(c).not.toContain('path:')
    expect((c.match(/service:/g) || []).length).toBe(2)
  })
})

describe('named-only start', () => {
  let home: string
  let realHome: string | undefined

  beforeEach(() => {
    realHome = process.env.DSH_HOME
    home = mkdtempSync(join(tmpdir(), 'dsh-ingress-'))
    process.env.DSH_HOME = home
    mockSpawn.mockReset()
    resetForTests()
  })

  afterEach(() => {
    if (realHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = realHome
    rmSync(home, { recursive: true, force: true })
    resetForTests()
  })

  it('missing named fields reject with the named-tunnel message and never spawn', async () => {
    const dir = join(home, 'dsh-maestro-remote')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ version: 1, domains: { tunnel: { hostname: 'h.example.com' } } }))
    let provided: any
    const ctx: any = {
      effect: (fn: () => unknown) => { fn(); return () => {} },
      logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
      get: () => undefined,
      provide: (_name: string, value: unknown) => { provided = value },
      webServer: { port: 3099 },
    }
    apply(ctx)
    await provided.initialReady()
    const status = await provided.start()
    expect(status.running).toBe(false)
    expect(status.phase).toBe('error')
    expect(status.errorMessage).toMatch(/Named tunnel requires/)
    expect(mockSpawn).not.toHaveBeenCalled()
  })
})
