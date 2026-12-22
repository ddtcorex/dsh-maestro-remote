import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadUserConfig, saveUserConfig } from '../src/host/config-store.ts'
import { resetForTests } from '../src/host/store.js'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'rstore-'))
  resetForTests()
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
  resetForTests()
})

describe('config-store v2 (lib-backed adapter)', () => {
  it('save writes into the package settings file, not a shared file', async () => {
    await saveUserConfig({ tunnelHostname: 'host.example', tunnelId: 'a6a31b92-1111-2222-3333-444455556666' }, home)
    const raw = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(raw.domains.tunnel.hostname).toBe('host.example')
    expect(raw.domains.tunnel.id).toBe('a6a31b92-1111-2222-3333-444455556666')
  })

  it('load reads its own store back through the flat view', async () => {
    await saveUserConfig({
      tunnelHostname: 'host.example',
      tunnelCredentialsFile: '/tmp/cred.json',
      tunnelId: 'a6a31b92-1111-2222-3333-444455556666',
    }, home)
    const cfg = await loadUserConfig(home)
    expect(cfg.tunnelHostname).toBe('host.example')
    expect(cfg.tunnelCredentialsFile).toBe('/tmp/cred.json')
    expect(cfg.tunnelId).toBe('a6a31b92-1111-2222-3333-444455556666')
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
    await saveUserConfig({ tunnelHostname: 'h' }, home)
    await saveUserConfig({ tunnelId: 'late' }, home)
    const cfg = await loadUserConfig(home)
    expect(cfg.tunnelHostname).toBe('h') // sibling survived
    expect(cfg.tunnelId).toBe('late')
  })

  it('sidecar file is owner-only (0600)', async () => {
    await saveUserConfig({ lastTunnelRunning: true }, home)
    const st = await stat(join(home, 'dsh-maestro-remote', 'runtime.json'))
    expect(st.mode & 0o777).toBe(0o600)
  })

  it('ignores retired settings keys and leaves them untouched in an existing file', async () => {
    const dir = join(home, 'dsh-maestro-remote')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'settings.json'), JSON.stringify({
      version: 1,
      domains: {
        tunnel: {
          mode: 'quick',
          proxyPort: 3081,
          lanPort: 3080,
          lanPinEnabled: true,
          pinSessionTtlHours: 24,
          hostname: 'legacy.example.com',
        },
      },
    }))
    resetForTests()
    const cfg = await loadUserConfig(home)
    expect(cfg.tunnelHostname).toBe('legacy.example.com')
    expect(cfg as Record<string, unknown>).not.toHaveProperty('proxyPort')
    expect(cfg as Record<string, unknown>).not.toHaveProperty('lanPort')
    expect(cfg as Record<string, unknown>).not.toHaveProperty('pinSessionTtlHours')

    await saveUserConfig({ tunnelHostname: 'updated.example.com' }, home)
    const raw = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'settings.json'), 'utf8'))
    expect(raw.domains.tunnel).toMatchObject({
      mode: 'quick',
      proxyPort: 3081,
      lanPort: 3080,
      lanPinEnabled: true,
      pinSessionTtlHours: 24,
      hostname: 'updated.example.com',
    })
  })
})
