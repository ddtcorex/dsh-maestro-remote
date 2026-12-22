/**
 * Loopback RPC for the tunnel, on this package's own channel.
 *
 * These endpoints are served by the `maestroTunnel` service this package
 * provides. Endpoint strings are the stable `maestro.*` names, for example
 * `maestro.tunnelStart`.
 *
 * Every answer uses the `RpcResult` envelope. A bare `{ ok: true }` is not a
 * usable success: clients read `res.value`, so it answers every field with
 * `undefined` and renders an empty form that saves nothing.
 */
import { load, set } from './store.js'

/** Single segment, per the harness channel contract. */
export const RPC_CHANNEL = '/dsh-maestro-remote'

type Ok<T> = { ok: true; value: T }
type Failure = { ok: false; error: string }

const ok = <T>(value: T): Ok<T> => ({ ok: true, value })
const fail = (error: string): Failure => ({ ok: false, error })

/** The slice of `maestroTunnel` these endpoints use, so a test can pass a double. */
export interface TunnelLike {
  status(): unknown
  start(): Promise<unknown>
  stop(): Promise<unknown>
}

export interface RpcDeps {
  tunnel: TunnelLike
}

/**
 * The tunnel keys remote owns, and nothing else.
 *
 * Every one of them lives in the SAME `tunnel` domain, so the set is a
 * whitelist of key names rather than a flat-to-dotted map.
 *
 * The names are the NESTED ones `maestro.getConfig` answers and the tunnel
 * reads. They have a different flat alias in the store's key map —
 * `tunnelHostname`→`tunnel.hostname`, `tunnelId`→`tunnel.id`,
 * `tunnelCredentialsFile`→`tunnel.credentialsFile` — and the set lists the
 * nested names, not the aliases. An alias would be stored as
 * `domains.tunnel.tunnelHostname`, which nothing reads back, so the Public
 * hostname field would render empty while the tunnel served a hostname.
 */
const SAVABLE = new Set(['id', 'credentialsFile', 'hostname'])

async function saveTunnelConfig(payload: unknown): Promise<Ok<unknown> | Failure> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return fail('Settings payload must be a JSON object.')
  }
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
    if (!SAVABLE.has(key)) return fail(`Unknown settings key "${key}".`)
    patch[key] = value
  }
  await set('tunnel', patch)
  return ok((await load()).domains.tunnel)
}

export function createRpcHandler(deps: RpcDeps): (endpoint: string, payload: unknown) => Promise<Ok<unknown> | Failure> {
  const { tunnel } = deps
  return async (endpoint, payload) => {
    try {
      switch (endpoint) {
        case 'maestro.status':
          return ok(tunnel.status())
        case 'maestro.tunnelStart':
          return ok(await tunnel.start())
        case 'maestro.tunnelStop':
          return ok(await tunnel.stop())
        case 'maestro.saveConfig':
          return await saveTunnelConfig(payload)
        case 'maestro.getConfig':
          // The tunnel domain, and nothing else. Another plugin's keys are not
          // readable through this channel even though they share the file.
          return ok((await load()).domains.tunnel ?? {})
        default:
          return fail(`unknown endpoint: ${String(endpoint)}`)
      }
    } catch (e: unknown) {
      return fail(e instanceof Error ? e.message : String(e))
    }
  }
}
