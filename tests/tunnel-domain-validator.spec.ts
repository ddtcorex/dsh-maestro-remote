/**
 * The `tunnel` domain is remote's. `defineDomain` validates the MERGED domain
 * on every write, so the validator has to accept a whole `tunnel` object, not
 * just a patch. It checks the named-tunnel fields this plugin owns and stays
 * silent about keys it does not own — including retired proxy/PIN/LAN keys
 * that remain in an existing settings file — so a legacy file still loads.
 */
import { describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { definedDomains, load, set } from '../src/host/store.js'
import { tunnelValidator } from '../src/host/tunnel-validator.js'
import '../src/host/tunnel-validator.js'

describe('tunnel domain validator', () => {
  it('registers the tunnel domain with the store', () => {
    expect(definedDomains()).toContain('tunnel')
  })

  it('accepts a legacy domain carrying retired keys beside the named fields, and keeps the named keys', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'remote-tunnel-'))
    const legacy = {
      mode: 'quick',
      lanPort: 3080,
      pinSessionTtlHours: 24,
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hostname: 'tunnel.example.invalid',
      credentialsFile: '/srv/secrets/aaaaaaaa-credentials.json',
    }
    expect(tunnelValidator.parse(legacy)).toEqual({ ok: true })
    await set('tunnel', legacy, { dshHome: dir })
    const doc = await load({ dshHome: dir })
    expect(doc.domains.tunnel).toMatchObject({
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      hostname: 'tunnel.example.invalid',
      credentialsFile: '/srv/secrets/aaaaaaaa-credentials.json',
      mode: 'quick',
      lanPort: 3080,
      pinSessionTtlHours: 24,
    })
  })

  it('rejects a non-object domain', () => {
    expect(tunnelValidator.parse('nope').ok).toBe(false)
    expect(tunnelValidator.parse([]).ok).toBe(false)
  })

  it('rejects a non-string hostname or credentialsFile', () => {
    expect(tunnelValidator.parse({ hostname: 123 }).ok).toBe(false)
    expect(tunnelValidator.parse({ credentialsFile: 123 }).ok).toBe(false)
  })

  it('rejects a tunnel id that is not a UUID', () => {
    expect(tunnelValidator.parse({ id: 'a-readable-name' }).ok).toBe(false)
    expect(
      tunnelValidator.parse({ id: 'a6a31b92-1111-2222-3333-444455556666' }).ok,
    ).toBe(true)
  })

  it('says which key was wrong', () => {
    const result = tunnelValidator.parse({ id: 'a-readable-name' })
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.error).toContain('id')
  })

  it('ignores keys it does not own', () => {
    expect(tunnelValidator.parse({ someOtherPluginKey: { deep: true } }).ok).toBe(true)
    expect(tunnelValidator.parse({ mode: 'quick', lanPort: 3080, pinSessionTtlHours: 24 }).ok).toBe(true)
  })

  it('blocks a bad write through the store, not only through the validator', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'remote-tunnel-'))
    const good = 'a6a31b92-1111-2222-3333-444455556666'
    await set('tunnel', { id: good }, { dshHome: dir })

    await expect(set('tunnel', { id: 'a-readable-name' }, { dshHome: dir })).rejects.toThrow(/id/)

    const doc = await load({ dshHome: dir })
    expect((doc.domains.tunnel as { id?: unknown }).id).toBe(good)
  })
})
