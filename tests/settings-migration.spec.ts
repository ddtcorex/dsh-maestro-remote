import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load, get, set, resetForTests } from '../src/host/store.js'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'remote-migrate-'))
  resetForTests()
})
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

const newPath = (root = home) => join(root, 'dsh-maestro-remote', 'settings.json')
const oldPath = (root = home) => join(root, 'dsh-maestro-config', 'settings.json')
const absent = async (path: string) => {
  try { await access(path); return false } catch { return true }
}
const seedOld = async (doc: unknown, root = home) => {
  await mkdir(join(root, 'dsh-maestro-config'), { recursive: true })
  await writeFile(oldPath(root), JSON.stringify(doc), 'utf8')
}
const seedNew = async (doc: unknown, root = home) => {
  await mkdir(join(root, 'dsh-maestro-remote'), { recursive: true })
  await writeFile(newPath(root), JSON.stringify(doc), 'utf8')
}

describe('remote settings migration', () => {
  it('load returns the old tunnel domain and never creates the new file', async () => {
    await seedOld({ version: 1, domains: { tunnel: { hostname: 'tunnel.example.com' } } })
    const doc = await load({ dshHome: home })
    expect(doc).toEqual({ version: 1, domains: { tunnel: { hostname: 'tunnel.example.com' } } })
    expect(await absent(newPath())).toBe(true)
  })

  it('set seeds the new file with the old tunnel domain merged under the patch; old file byte-identical', async () => {
    await seedOld({ version: 1, domains: { tunnel: { hostname: 'tunnel.example.com', proxyPort: 3081 } } })
    const before = await readFile(oldPath(), 'utf8')
    await set('tunnel', { proxyPort: 4000 }, { dshHome: home })
    const raw = JSON.parse(await readFile(newPath(), 'utf8'))
    expect(raw.domains.tunnel).toEqual({ hostname: 'tunnel.example.com', proxyPort: 4000 })
    expect(await readFile(oldPath(), 'utf8')).toBe(before)
  })

  it('copies only the tunnel domain: supervisor and notifier keys are not copied', async () => {
    await seedOld({
      version: 1,
      domains: {
        supervisor: { intervalMs: 7000 },
        notifier: { telegram: { botToken: 'secret' } },
      },
    })
    expect(await load({ dshHome: home })).toEqual({ version: 1, domains: {} })
    expect(await get('tunnel', { dshHome: home })).toBeUndefined()
    await set('tunnel', { hostname: 'only.example.com' }, { dshHome: home })
    const raw = JSON.parse(await readFile(newPath(), 'utf8'))
    expect(raw.domains).toEqual({ tunnel: { hostname: 'only.example.com' } })
  })

  it('missing or malformed old file starts empty without throwing', async () => {
    expect(await load({ dshHome: home })).toEqual({ version: 1, domains: {} })
    await mkdir(join(home, 'dsh-maestro-config'), { recursive: true })
    await writeFile(oldPath(), '{broken', 'utf8')
    await resetForTests()
    expect(await load({ dshHome: home })).toEqual({ version: 1, domains: {} })
    await expect(set('tunnel', { hostname: 'h.example.com' }, { dshHome: home })).resolves.toBeUndefined()
    expect(JSON.parse(await readFile(newPath(), 'utf8')).domains.tunnel).toEqual({ hostname: 'h.example.com' })
  })

  it('an existing new file always wins over the old file', async () => {
    await seedOld({ version: 1, domains: { tunnel: { hostname: 'old.example.com' } } })
    await seedNew({ version: 1, domains: { tunnel: { hostname: 'new.example.com' } } })
    expect(await get('tunnel', { dshHome: home })).toEqual({ hostname: 'new.example.com' })
    await set('tunnel', { proxyPort: 3099 }, { dshHome: home })
    const raw = JSON.parse(await readFile(newPath(), 'utf8'))
    expect(raw.domains.tunnel).toEqual({ hostname: 'new.example.com', proxyPort: 3099 })
  })

  it('dshHome override resolves both files under that home', async () => {
    const other = await mkdtemp(join(tmpdir(), 'remote-migrate-other-'))
    try {
      await seedOld({ version: 1, domains: { tunnel: { hostname: 'other.example.com' } } }, other)
      expect(await get('tunnel', { dshHome: home })).toBeUndefined()
      expect(await get('tunnel', { dshHome: other })).toEqual({ hostname: 'other.example.com' })
      await set('tunnel', { proxyPort: 4001 }, { dshHome: other })
      expect(JSON.parse(await readFile(newPath(other), 'utf8')).domains.tunnel).toEqual({
        hostname: 'other.example.com',
        proxyPort: 4001,
      })
      expect(await absent(newPath(home))).toBe(true)
    } finally {
      await rm(other, { recursive: true, force: true })
    }
  })
})
