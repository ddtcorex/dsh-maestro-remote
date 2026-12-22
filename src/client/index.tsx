/**
 * dsh-maestro-remote — client bundle entry.
 *
 * The bundle has one module: the `settings.section` id `maestro-remote`
 * (order 31), named tunnel hostname, status and actions.
 */
import * as React from 'react'
import { TunnelSettings } from './remote/TunnelSettings.js'
import { REMOTE_CSS } from './remote/styles.js'

/** This package's own channel; the endpoints it serves. */
const REMOTE_CHANNEL = '/dsh-maestro-remote'

export type RpcCall = (endpoint: string, payload?: unknown) => Promise<any>

/**
 * Unwrap the `RpcResult` envelope. A bare `{ ok: true }` is not a usable
 * answer: the value is what the form renders, so an endpoint that forgets it
 * produces an empty card that saves nothing and reports no error.
 */
function unwrap(res: any): any {
  return res && typeof res === 'object' && 'ok' in res ? (res.ok ? res.value : null) : res
}

function makeRpcCall(ctx: any): RpcCall {
  return async (endpoint, payload) => {
    const conn = ctx.get?.('connection')
    if (conn?.rpc?.call === undefined) throw new Error('RPC not available')
    const res = await conn.rpc.call(REMOTE_CHANNEL, endpoint, payload ?? {})
    const value = unwrap(res)
    if (value === null) {
      throw new Error(String(res?.error?.message ?? res?.error ?? endpoint))
    }
    return value
  }
}

function installStyleTag(css: string, pluginCss: string): () => void {
  if (typeof document === 'undefined') return () => {}
  const tag = document.createElement('style')
  tag.dataset.plugin = '@ddtcorex/dsh-maestro-remote'
  tag.dataset.pluginCss = pluginCss
  tag.textContent = css
  document.head.appendChild(tag)
  return () => {
    document.querySelector(`style[data-plugin-css="${pluginCss}"]`)?.remove()
  }
}

export const inject = ['slots', 'connection'] as const

function applySettings(ctx: any): void {
  const slots = ctx.get?.('slots')
  if (!slots?.inject || !slots?.register) return

  const rpcCall = makeRpcCall(ctx)

  ctx.effect(() => installStyleTag(REMOTE_CSS, 'maestro-remote/settings.css'), 'maestro-remote: settings css')

  ctx.effect(() => {
    const dispose = slots.inject('settings.section', () =>
      slots.register(
        {
          name: 'settings.section',
          id: 'maestro-remote',
          order: 31,
          label: () => 'Maestro Remote',
          inject: () => ({ rpcCall }),
        },
        (props: { rpcCall: RpcCall }) => React.createElement(TunnelSettings, props),
      ),
    )
    return () => {
      try {
        ;(dispose as any)?.()
      } catch {
        // Teardown must never throw.
      }
    }
  }, 'maestro-remote: settings')
}

export function apply(ctx: any): void {
  try {
    applySettings(ctx)
  } catch (err) {
    console.error('[dsh-maestro-remote] remote client module failed to apply', err)
  }
}

export default { inject, apply }
