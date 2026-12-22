import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resetForTests } from '../src/host/store.js'

/**
 * The Public hostname field, end to end against the real store.
 *
 * `maestro.saveConfig` speaks the NESTED domain vocabulary (`hostname`) that
 * `maestro.getConfig` answers, while the tunnel consumes the FLAT view
 * (`tunnelHostname`), which `readFlat` produces from `domains.tunnel.hostname`.
 * Writing the flat alias instead stores a key nothing reads back, and the
 * field renders empty while the tunnel serves a hostname.
 *
 * DSH_HOME is pinned for every write. The store resolves
 * `DSH_HOME ?? ~/.dsh` per call and `set()` deep-merges, so a test that
 * forgets it silently overwrites the operator's real settings.
 */
const created: string[] = []
let home = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'dsh-remote-hostname-'))
  created.push(home)
  process.env.DSH_HOME = home
  resetForTests()
})

afterEach(() => {
  delete process.env.DSH_HOME
  resetForTests()
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('tunnel hostname round trip', () => {
  it('writes hostname and reads it back as the flat alias the tunnel consumes', async () => {
    const { createRpcHandler } = await import('../src/host/rpc.js')
    const { loadUserConfig } = await import('../src/host/config-store.js')

    const handler = createRpcHandler({
      tunnel: {
        status: () => ({ running: false, phase: 'idle' }),
        start: async () => ({}),
        stop: async () => ({}),
      } as any,
    })

    const saved: any = await handler('maestro.saveConfig', { hostname: 'tunnel.example.com' })
    expect(saved.ok, JSON.stringify(saved)).toBe(true)

    const read: any = await handler('maestro.getConfig', {})
    expect(read.ok).toBe(true)
    expect(read.value.hostname).toBe('tunnel.example.com')
    expect(read.value.tunnelHostname).toBeUndefined()

    const cfg = await loadUserConfig()
    expect(cfg.tunnelHostname).toBe('tunnel.example.com')
  })

  it('never writes the flat alias into the domain', async () => {
    const { createRpcHandler } = await import('../src/host/rpc.js')
    const handler = createRpcHandler({
      tunnel: {
        status: () => ({ running: false, phase: 'idle' }),
        start: async () => ({}),
        stop: async () => ({}),
      } as any,
    })

    const res: any = await handler('maestro.saveConfig', { tunnelHostname: 'wrong.example.com' })
    expect(res.ok).toBe(false)

    const read: any = await handler('maestro.getConfig', {})
    expect(read.value.hostname).toBeUndefined()
    expect(read.value.tunnelHostname).toBeUndefined()
  })
})
