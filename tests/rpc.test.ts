import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRpcHandler, RPC_CHANNEL } from '../src/host/rpc.js'
import { resetForTests } from '../src/host/store.js'

/**
 * These endpoints are served by this package's own `maestroTunnel`
 * service, on this package's channel.
 *
 * The envelope is the point. A bare `{ ok: true }` with no `value` is not a
 * usable answer: every client reads `res.value`, so the Settings card would
 * render an empty form that saves nothing, with no error anywhere.
 */

let home: string
let realHome: string | undefined

function deps() {
  const maestroTunnel = {
    status: vi.fn(() => ({ running: true, phase: 'ready' })),
    start: vi.fn(async () => ({ running: true, phase: 'ready' })),
    stop: vi.fn(async () => ({ running: false, phase: 'idle' })),
    initialReady: vi.fn(async () => {}),
  }
  const handler = createRpcHandler({ tunnel: maestroTunnel as never })
  return { handler, maestroTunnel }
}

beforeEach(() => {
  realHome = process.env.DSH_HOME
  home = mkdtempSync(join(tmpdir(), 'remote-rpc-'))
  process.env.DSH_HOME = home
  resetForTests()
})
afterEach(() => {
  if (realHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = realHome
  rmSync(home, { recursive: true, force: true })
  resetForTests()
})

describe('the RpcResult envelope', () => {
  it('answers a known endpoint with ok and a value, never a bare ok', async () => {
    const { handler } = deps()
    const res: any = await handler('maestro.status', {})
    expect(res.ok).toBe(true)
    expect(res).toHaveProperty('value')
    expect(res.value).toEqual({ running: true, phase: 'ready' })
  })

  it('answers an unknown endpoint with ok:false and a message', async () => {
    const { handler } = deps()
    const res: any = await handler('maestro.nope', {})
    expect(res.ok).toBe(false)
    expect(typeof res.error).toBe('string')
  })

  it('turns a thrown tunnel failure into ok:false instead of rejecting', async () => {
    const { handler, maestroTunnel } = deps()
    maestroTunnel.start.mockRejectedValueOnce(new Error('cloudflared missing'))
    const res: any = await handler('maestro.tunnelStart', {})
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/cloudflared missing/)
  })

  it('serves on this package own channel', () => {
    expect(RPC_CHANNEL).toBe('/dsh-maestro-remote')
  })
})

describe('tunnel endpoints', () => {
  it('delegates status, start and stop to the tunnel service', async () => {
    const { handler, maestroTunnel } = deps()
    await handler('maestro.status', {})
    await handler('maestro.tunnelStart', {})
    await handler('maestro.tunnelStop', {})
    expect(maestroTunnel.status).toHaveBeenCalled()
    expect(maestroTunnel.start).toHaveBeenCalled()
    expect(maestroTunnel.stop).toHaveBeenCalled()
  })
})

describe('removed remote-access endpoints', () => {
  it('answers unknown endpoint for every PIN, LAN and proxy endpoint', async () => {
    const { handler } = deps()
    for (const endpoint of [
      'maestro.getPin',
      'maestro.rotatePin',
      'maestro.lanPin.status',
      'maestro.lanPin.setEnabled',
      'maestro.lanPin.rotate',
      'maestro.proxyStatus',
    ]) {
      const res: any = await handler(endpoint, {})
      expect(res.ok, `${endpoint} must not exist`).toBe(false)
      expect(res.error, endpoint).toMatch(/unknown endpoint/)
    }
  })
})

describe('maestro.saveConfig key names', () => {
  it('accepts the named tunnel keys', async () => {
    const { handler } = deps()
    const values: Record<string, string> = {
      id: 'a6a31b92-1111-2222-3333-444455556666',
      credentialsFile: '/home/user/.cloudflared/a6a31b92.json',
      hostname: 'host.example.com',
    }
    for (const [key, value] of Object.entries(values)) {
      const res: any = await handler('maestro.saveConfig', { [key]: value })
      expect(res.ok, `${key} must be accepted`).toBe(true)
    }
    const read: any = await handler('maestro.getConfig', {})
    expect(read.value).toMatchObject(values)
  })

  it('refuses the retired proxy, PIN and mode settings keys', async () => {
    const { handler } = deps()
    for (const key of ['mode', 'proxyPort', 'lanPinEnabled', 'pinSessionTtlHours'] as const) {
      const res: any = await handler('maestro.saveConfig', { [key]: 'x' })
      expect(res.ok, `${key} must be refused`).toBe(false)
      expect(res.error, key).toMatch(/Unknown settings key/)
    }
  })

  it('rejects a key the tunnel never reads, rather than storing it silently', async () => {
    const { handler } = deps()
    const res: any = await handler('maestro.saveConfig', { tunnelHostname: 'host.example.com' })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Unknown settings key/)
  })

  it('still refuses an unknown key outright', async () => {
    const { handler } = deps()
    const res: any = await handler('maestro.saveConfig', { notAKey: 1 })
    expect(res.ok).toBe(false)
  })
})
