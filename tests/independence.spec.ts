import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { storePath } from '../src/host/store.js'
import { saveUserConfig } from '../src/host/config-store.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const FOREIGN_DEP = /^@ddtcorex\/dsh-maestro-/

function srcFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...srcFiles(full))
    else out.push(full)
  }
  return out
}

let home: string
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), 'remote-indep-')) })
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

describe('plugin independence', () => {
  it('publishes under its own name and depends on no other dsh-maestro package', () => {
    expect(pkg.name).toBe('@ddtcorex/dsh-maestro-remote')
    for (const section of ['dependencies', 'peerDependencies', 'devDependencies']) {
      for (const key of Object.keys(pkg[section] ?? {})) {
        expect(key, `${section}.${key}`).not.toMatch(FOREIGN_DEP)
      }
    }
  })

  it('imports no other dsh-maestro package anywhere under src/', () => {
    const own = pkg.name as string
    for (const file of srcFiles(join(root, 'src'))) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](@ddtcorex\/dsh-maestro-[^'"]+)['"]/g)) {
        const name = m[1].split('/').slice(0, 2).join('/')
        expect(name, `${file} imports ${m[1]}`).toBe(own)
      }
    }
  })

  it('resolves its settings file under its own directory', () => {
    expect(storePath({ dshHome: home })).toBe(join(home, 'dsh-maestro-remote', 'settings.json'))
  })

  it('keeps runtime state in its own runtime.json sidecar', async () => {
    await saveUserConfig({ lastTunnelRunning: true }, home)
    const sidecar = JSON.parse(await readFile(join(home, 'dsh-maestro-remote', 'runtime.json'), 'utf8'))
    expect(sidecar.lastTunnelRunning).toBe(true)
  })
})
