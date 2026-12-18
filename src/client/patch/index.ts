/**
 * dsh-maestro-patch — client half.
 * Zero-fork shim: viewport, apple-touch-icon link, trusted-proxy isLoopback.
 */

import { installViewportPatch } from './patches/viewport.js'
import { installAppleIcon } from './patches/apple-icon.js'
import { patchConnectionIsLoopback } from './patches/connection.js'

export interface ClientContext {
  effect(install: () => unknown, label?: string): unknown
  get(service: string): unknown
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => installViewportPatch(), 'maestro-patch:viewport')
  ctx.effect(() => installAppleIcon(), 'maestro-patch:apple-icon')
  patchConnectionIsLoopback(ctx as never)
}
