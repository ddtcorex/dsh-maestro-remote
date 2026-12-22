import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('client bundle identity', () => {
  it('drops the superseded viewport, icon and loopback patches', () => {
    const bundle = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
    expect(bundle).not.toContain('__DSH_TRUSTED_PROXY__')
    expect(bundle).not.toContain('ownsHost')
    expect(existsSync(resolve(root, 'src/client/patch'))).toBe(false)
  })
})
