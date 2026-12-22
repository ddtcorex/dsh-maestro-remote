import { defineDomain, type DomainValidator } from './store.js'

/** Cloudflare tunnel ids are UUIDs; a readable name is not one. */
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

const bad = (error: string): { ok: false; error: string } => ({ ok: false, error })

/**
 * Schema for the `tunnel` domain, which this plugin owns in its own store.
 *
 * `defineDomain` receives the domain as it will be AFTER the patch is merged,
 * so every key is optional here and an absent key is never an error — only a
 * present key of the wrong shape is. Keys this plugin does not own are left
 * alone: another writer's value must not be rejected by these rules, and old
 * proxy/PIN/LAN keys already in a settings file stay untouched and load fine.
 */
export const tunnelValidator: DomainValidator = {
  parse(value: unknown) {
    if (value == null) return { ok: true }
    if (typeof value !== 'object' || Array.isArray(value)) {
      return bad('tunnel must be an object')
    }
    const v = value as Record<string, unknown>

    if (v.id !== undefined && v.id !== null && v.id !== '' && !UUID_RE.test(String(v.id))) {
      return bad('tunnel.id must be a tunnel UUID')
    }
    if (v.hostname !== undefined && v.hostname !== null && typeof v.hostname !== 'string') {
      return bad('tunnel.hostname must be a string')
    }
    if (v.credentialsFile !== undefined && v.credentialsFile !== null && typeof v.credentialsFile !== 'string') {
      return bad('tunnel.credentialsFile must be a string')
    }
    return { ok: true }
  },
}

/** Side-effect import: this module IS the registration for the `tunnel` domain. */
try { defineDomain('tunnel', tunnelValidator) } catch {}
