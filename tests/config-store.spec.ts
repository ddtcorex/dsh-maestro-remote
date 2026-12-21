import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadUserConfig, saveUserConfig, type MaestroUserConfig } from '../src/host/config-store.ts'

let home: string
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), 'rstore-')) })
afterEach(async () => { await rm(home, { recursive: true, force: true }) })


describe('config-store v2 (lib-backed adapter)', () => {
  it('save writes into the package settings file, not a shared file', async () => {
    await saveUserConfig({ tunnelHostname: 'host.example', tunnelMode: 'named' }, home)
    const raw = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(raw.domains.tunnel.hostname).toBe('host.example')
    expect(raw.domains.tunnel.mode).toBe('named')
  })

  it('load reads its own store back through the flat view', async () => {
    await saveUserConfig({
      tunnelHostname: 'host.example',
      proxyPort: 4000,
      lanPort: 4100,
    }, home)
    const cfg = await loadUserConfig(home)
    expect(cfg.tunnelHostname).toBe('host.example')
    expect(cfg.proxyPort).toBe(4000)
    expect(cfg.lanPort).toBe(4100)
  })

  it('lastTunnelRunning is machine state — routed to the package sidecar, not settings', async () => {
    await saveUserConfig({ lastTunnelRunning: true, tunnelId: 'tid' }, home)
    const sidecar = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'runtime.json'), 'utf8'))
    expect(sidecar.lastTunnelRunning).toBe(true)
    const store = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(JSON.stringify(store)).not.toContain('lastTunnelRunning')
    expect((await loadUserConfig(home)).lastTunnelRunning).toBe(true)
  })

  it('save merges without losing sibling keys across domains', async () => {
    await saveUserConfig({ proxyPort: 4000, tunnelHostname: 'h' }, home)
    await saveUserConfig({ tunnelId: 'late' }, home)
    const cfg = await loadUserConfig(home)
    expect(cfg.proxyPort).toBe(4000) // sibling survived
    expect(cfg.tunnelId).toBe('late')
    expect(cfg.tunnelHostname).toBe('h')
  })

  it('sidecar file is owner-only (0600)', async () => {
    await saveUserConfig({ lastTunnelRunning: true }, home)
    const st = await stat(join(home, 'dsh-maestro-remote', 'runtime.json'))
    expect(st.mode & 0o777).toBe(0o600)
  })

  it('round-trips pinSessionTtlHours into the tunnel domain', async () => {
    await saveUserConfig({ pinSessionTtlHours: 8 }, home)
    expect((await loadUserConfig(home)).pinSessionTtlHours).toBe(8)
    const store = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(store.domains.tunnel.pinSessionTtlHours).toBe(8)
  })
})
