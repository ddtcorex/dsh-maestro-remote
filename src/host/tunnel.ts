import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { loadUserConfig, saveUserConfig } from './config-store.js'
import { findTokenLoginUrl, type Entry } from './login-url.js'
import { notifyTunnelReady } from './startup-notify.js'
import { createTunnelWatchdog } from './tunnel-watchdog.js'
import { createSerializedWriter } from './serialized-writes.js'
// Side-effect import: registers the `tunnel` domain validator with the embedded
// store. This row is the one that WRITES that domain (start, stop), so the
// registration belongs here as well as in index.ts — whichever row Cordis
// loads first, the first write from either is already checked.
import './tunnel-validator.js'

export interface NamedTunnelConfigParams {
  dshHome: string
  tunnelId: string
  credentialsFile: string
  hostname: string
  port: number // webServer.port — single ingress
}
export async function writeNamedTunnelConfig(params: NamedTunnelConfigParams): Promise<string> {
  const path = join(params.dshHome, 'dsh-maestro-remote', 'cloudflared-config.yml')
  const content = `tunnel: ${params.tunnelId}
credentials-file: ${params.credentialsFile}
ingress:
  - hostname: ${params.hostname}
    service: http://127.0.0.1:${params.port}
  - service: http_status:404
`
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, 'utf-8')
  return path
}

export interface NamedTunnelHandle {
  process: ChildProcess
  kill: () => void
  /** Register a callback fired when the cloudflared process exits; returns an unsubscriber. */
  onExit: (callback: (code: number | null, spawnError?: Error) => void) => () => void
  /** Output collected from the child, for a first-meaningful-line error message. */
  output: () => string
}

/** Lines that read like the actual failure. */
const FAILURE_LINE_RE = /\b(?:error|failed|failure|incorrect usage|invalid|unable|refused|denied|not found|no such|panic|fatal|unexpected)\b/i
/** Lines that are part of cloudflared's usage/help block. */
const HELP_LINE_RE = /^(?:usage|name|flags?|commands?|global options|arguments?|description|examples?|help|version)\b[:\s]/i
/** The `cloudflared <command> ...` synopsis line of a help block. */
const SYNOPSIS_LINE_RE = /^cloudflared\b/i

/**
 * The first line of cloudflared output that explains the failure.
 *
 * The last line is useless here: a rejected flag or config makes cloudflared
 * print its whole usage block, so the tail is help text. Prefer the first line
 * that reads like a failure; otherwise the first line that is neither help nor
 * a flag.
 */
export function firstMeaningfulErrorLine(output: string): string | undefined {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const explicit = lines.find((line) => FAILURE_LINE_RE.test(line))
  if (explicit !== undefined) return explicit
  return lines.find((line) => !HELP_LINE_RE.test(line) && !SYNOPSIS_LINE_RE.test(line) && !line.startsWith('-'))
}

/** Message for a missing binary. */
export const MISSING_CLOUDFLARED_MESSAGE = 'cloudflared is not installed on PATH — install it and retry'

/** The error message shown when a tunnel process ends or fails to spawn. */
export function cloudflaredExitMessage(code: number | null, output: string, spawnError?: Error): string {
  if ((spawnError as { code?: string } | undefined)?.code === 'ENOENT') return MISSING_CLOUDFLARED_MESSAGE
  const reason = firstMeaningfulErrorLine(output)
  const suffix = reason === undefined ? '' : ` — ${reason}`
  return `cloudflared process exited (code=${code ?? 'signal'})${suffix}`
}

/** argv for the named-tunnel child. `--no-autoupdate` keeps a long-running tunnel from restarting itself mid-session. */
export function namedTunnelArgs(configPath: string, tunnelId: string): string[] {
  return ['tunnel', '--no-autoupdate', '--config', configPath, 'run', tunnelId]
}

/** Keep the first bytes of child output so an error line is still available after exit. */
function createOutputBuffer(limit = 8192): { push: (chunk: Buffer | string) => void; text: () => string } {
  let kept = ''
  return {
    push(chunk: Buffer | string): void {
      if (kept.length >= limit) return
      kept += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (kept.length > limit) kept = kept.slice(0, limit)
    },
    text(): string {
      return kept
    },
  }
}

/** Spawn a named (locally-managed) tunnel using a config.yml written by writeNamedTunnelConfig. */
export function startNamedTunnel({ configPath, tunnelId }: { configPath: string; tunnelId: string }): NamedTunnelHandle {
  const child = spawn('cloudflared', namedTunnelArgs(configPath, tunnelId), { stdio: ['ignore', 'pipe', 'pipe'] })
  const output = createOutputBuffer()
  child.stdout?.on('data', (chunk: Buffer) => output.push(chunk))
  child.stderr?.on('data', (chunk: Buffer) => output.push(chunk))
  child.on('error', (err) => { output.push(err.message) })
  return { process: child, kill: () => { child.kill() }, onExit: makeOnExit(child), output: () => output.text() }
}

/** Fan child-exit events out to registered listeners. */
function makeOnExit(child: ChildProcess): (callback: (code: number | null, spawnError?: Error) => void) => () => void {
  const listeners = new Set<(code: number | null, spawnError?: Error) => void>()
  let settled = false
  const notify = (code: number | null, spawnError?: Error): void => {
    if (settled) return
    settled = true
    for (const listener of listeners) listener(code, spawnError)
  }
  child.on('exit', (code) => notify(code))
  child.on('error', (err) => notify(null, err))
  return (callback) => {
    listeners.add(callback)
    return () => { listeners.delete(callback) }
  }
}

export interface TunnelStatus {
  running: boolean
  publicUrl?: string
  phase: 'idle' | 'starting' | 'ready' | 'error'
  errorMessage?: string
  /** Set when the tunnel is ready but the machine profile does not advertise/trust the tunnel hostname. */
  configWarning?: string
}

export interface TunnelController {
  start: () => Promise<TunnelStatus>
  stop: () => Promise<TunnelStatus>
  status: () => TunnelStatus
  /** Resolves after any configured boot-time tunnel restore has settled. */
  initialReady: () => Promise<void>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    maestroTunnel: {
      status(): any
      start(): Promise<any>
      stop(): Promise<any>
      initialReady(): Promise<void>
    }
  }
}

export const name = 'maestro-tunnel'
// Deliberately NOT injecting 'connection' here: declaring it forces Cordis to
// defer this plugin's apply() until the connection service is ready, which
// shifted maestro-tunnel's load order relative to the optional
// maestro-notifier service and made the startup Telegram notification stop
// firing.
// 'webApp' must be declared: Cordis throws when a fiber reads a service it did
// not inject, and the login link needs the advertised URL.
export const inject = ['webServer', 'webApp']

const MISSING_NAMED_CONFIG_MESSAGE =
  'Named tunnel requires tunnelId, tunnelCredentialsFile and tunnelHostname — quick tunnels are not supported; run `cloudflared tunnel login` then `cloudflared tunnel create <name>` once, then save those values.'

export function apply(ctx: Context): void {
  let current: { handle: NamedTunnelHandle; url: string; disposeExit: () => void } | undefined
  let status: TunnelStatus = { running: false, phase: 'idle' }
  // In-flight start (single-flight): concurrent start calls share one attempt
  // so two callers can never spawn two cloudflared processes.
  let starting: Promise<TunnelStatus> | undefined
  /** Aborts an in-flight start; stop() uses this so a half-started tunnel dies. */
  let startAbort: AbortController | undefined
  let disposed = false

  /**
   * Self-healing: the boot-time restore runs once, but a child that dies
   * afterwards — or a transient boot failure — must not leave the tunnel
   * down until the next hand restart. Retries keep firing with backoff for
   * as long as the persisted intent (`lastTunnelRunning`) is still set; an
   * explicit stop clears that intent and cancels every pending retry.
   */
  const watchdog = createTunnelWatchdog({
    onRetry: () => {
      // The watchdog fires on its own timer: a rejection here must not reach
      // the host's unhandled-rejection path (fatal), and the next retry still
      // fires either way.
      void retryStart().catch((err) => {
        ctx.logger?.warn?.(`maestro-tunnel: retry start failed — ${err instanceof Error ? err.message : String(err)}`)
      })
    },
  })

  /**
   * The only writer of the boot-restore intent. Serialized so a start() and a
   * stop() that overlap cannot interleave and let a slow `true` land after the
   * `false`; a start() superseded by stop() skips its write entirely (spec D9).
   */
  const persistLastTunnelRunning = createSerializedWriter<boolean>(async (running) => {
    await saveUserConfig({ lastTunnelRunning: running })
  })

  async function retryStart(): Promise<void> {
    if (current !== undefined || starting !== undefined) return
    const config = await loadUserConfig()
    if (config.lastTunnelRunning !== true) return
    await start()
  }

  const initialReady = (async () => {
    // The login link and the notifier come from sibling rows, so the restore
    // waits for the whole tree, as the host's own launch URL print does.
    await Promise.resolve((ctx as any).get?.('loader')?.await?.()).catch(() => {})
    if (disposed) return
    await maybeAutoRestore(await loadUserConfig())
  })()

  async function maybeAutoRestore(config: Awaited<ReturnType<typeof loadUserConfig>>): Promise<void> {
    if (config.lastTunnelRunning !== true) return
    if (config.tunnelId === undefined || config.tunnelCredentialsFile === undefined || config.tunnelHostname === undefined) {
      ctx.logger?.warn?.('maestro-tunnel: lastTunnelRunning is set but named config is incomplete — tunnel not restored')
      watchdog.notifyDown()
      return
    }
    await start()
    if (!status.running) watchdog.notifyDown()
  }

  function advertisedBase(): string | undefined {
    try {
      return String((ctx as any).webApp.getAdvertisedUrl())
    } catch {
      return undefined
    }
  }

  function collectLoginUrl(base: string): string | undefined {
    const entries: Entry[] = []
    try {
      ;(ctx as any).emit?.(ctx.webServer, 'webserver/entry-url', base, entries)
    } catch {
      return undefined
    }
    return findTokenLoginUrl(base, entries)
  }

  function originMatchesHostname(base: string | undefined, hostname: string): boolean {
    if (base === undefined) return false
    try {
      return new URL(base).origin === `https://${hostname}`
    } catch {
      return false
    }
  }

  function configWarningFor(hostname: string, originMatches: boolean, loginUrl: string | undefined): string | undefined {
    if (originMatches && loginUrl !== undefined) return undefined
    return `The tunnel hostname is not the advertised URL. Set web-runtime.publicUrl to https://${hostname}/ and connection.trustedHosts to ${hostname} in the machine profile.`
  }

  function notifierService(): import('./startup-notify.js').NotifierLike | undefined {
    return (ctx as any).get?.('maestroNotifier')
  }

  /** Wire process-exit tracking for a freshly started tunnel handle. */
  function watchExit(handle: NamedTunnelHandle): () => void {
    return handle.onExit((code, spawnError) => {
      // An intentional stop() killed the child; that is not a failure.
      if (current === undefined) return
      current = undefined
      // cloudflared puts an argument error at the HEAD and a runtime failure at
      // the TAIL, so the reported line must be picked, never blindly tailed (a
      // rejected flag would otherwise be reported as its usage text).
      status = { running: false, phase: 'error', errorMessage: cloudflaredExitMessage(code, handle.output(), spawnError) }
      watchdog.notifyDown()
    })
  }

  async function start(): Promise<TunnelStatus> {
    if (current !== undefined) return status
    if (starting !== undefined) return starting
    const abort = new AbortController()
    startAbort = abort
    const attempt: Promise<TunnelStatus> = (async () => {
      const userConfig = await loadUserConfig()
      if (abort.signal.aborted) return status
      status = { running: false, phase: 'starting' }
      let spawned: NamedTunnelHandle | undefined
      try {
        if (userConfig.tunnelId === undefined || userConfig.tunnelCredentialsFile === undefined || userConfig.tunnelHostname === undefined) {
          throw new Error(MISSING_NAMED_CONFIG_MESSAGE)
        }
        const dshHome = process.env.DSH_HOME ?? `${process.env.HOME}/.dsh`
        const port = (ctx as any).webServer.port
        const configPath = await writeNamedTunnelConfig({
          dshHome,
          tunnelId: userConfig.tunnelId,
          credentialsFile: userConfig.tunnelCredentialsFile,
          hostname: userConfig.tunnelHostname,
          port,
        })
        // A stop() or teardown during the awaits above must not leave a child behind.
        abort.signal.throwIfAborted()
        const handle = spawned = startNamedTunnel({ configPath, tunnelId: userConfig.tunnelId })
        const hostname = userConfig.tunnelHostname
        const base = advertisedBase()
        const originMatches = originMatchesHostname(base, hostname)
        // Only a token entry on the tunnel hostname is a usable login link; a
        // loopback link means the profile still lacks publicUrl and the
        // message should carry the profile hint instead.
        const loginUrl = originMatches && base !== undefined ? collectLoginUrl(base) : undefined
        const configWarning = configWarningFor(hostname, originMatches, loginUrl)
        if (configWarning !== undefined) ctx.logger?.warn?.(configWarning)
        current = { handle, url: `https://${hostname}`, disposeExit: watchExit(handle) }
        status = {
          running: true,
          publicUrl: current.url,
          phase: 'ready',
          ...(configWarning !== undefined ? { configWarning } : {}),
        }
        // A stop() that raced this start already persisted the intent: writing
        // `true` now would resurrect a tunnel the user just turned off.
        if (!abort.signal.aborted) await persistLastTunnelRunning(true)
        watchdog.notifyUp()
        if (!abort.signal.aborted) {
          notifyTunnelReady({
            status: () => status,
            loginUrl: () => loginUrl,
            notifier: notifierService,
            logger: ctx.logger,
            hostname,
          })
        }
      } catch (err) {
        if (spawned !== undefined && current?.handle !== spawned) spawned.kill()
        if (!abort.signal.aborted) {
          status = { running: false, phase: 'error', errorMessage: err instanceof Error ? err.message : String(err) }
          watchdog.notifyDown()
          notifyTunnelReady({
            status: () => status,
            loginUrl: () => undefined,
            notifier: notifierService,
            logger: ctx.logger,
            hostname: userConfig.tunnelHostname,
          })
        }
      } finally {
        // Only clear our own in-flight record: a stop-then-start sequence may
        // already have installed a newer attempt.
        if (startAbort === abort) startAbort = undefined
      }
      return status
    })()
    starting = attempt
    void attempt.finally(() => {
      // A settled attempt must not pin `starting`: retries and later manual
      // starts need a fresh attempt instead of reusing the stale promise.
      if (starting === attempt) starting = undefined
    }).catch(() => { /* the caller observes `attempt`; this second chain must not reject unhandled */ })
    return starting
  }

  async function stop(): Promise<TunnelStatus> {
    startAbort?.abort()
    startAbort = undefined
    starting = undefined
    watchdog.cancel()
    if (current !== undefined) {
      current.disposeExit()
      current.handle.kill()
      current = undefined
    }
    status = { running: false, phase: 'idle' }
    await persistLastTunnelRunning(false)
    return status
  }

  ctx.effect(() => async () => {
    disposed = true
    startAbort?.abort()
    starting = undefined
    watchdog.dispose()
    // Teardown stops the cloudflared child but deliberately keeps
    // lastTunnelRunning: the child dies with this process anyway, and the next
    // boot should restore what the user left running. Only an explicit user
    // stop clears the flag.
    if (current !== undefined) {
      current.disposeExit()
      current.handle.kill()
      current = undefined
    }
    status = { running: false, phase: 'idle' }
  }, 'maestro-tunnel teardown')

  const tunnelController: TunnelController = {
    start,
    stop,
    status: () => status,
    initialReady: () => initialReady,
  }
  ctx.provide('maestroTunnel', tunnelController)
}
