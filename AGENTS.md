# AGENTS.md — dsh-maestro-remote

> `CLAUDE.md` at the repo root is a symlink to `AGENTS.md`. Claude Code follows the same rule set as Codex CLI. Only edit `AGENTS.md` — never edit `CLAUDE.md` directly or replace the symlink with a copy.

## Purpose

Remote-access / tunneling plugin for the DeepSeek Harness (DSH): exposes a cloudflared tunnel + remote proxy so a DSH session can be reached remotely, with PIN auth and, when the optional `dsh-maestro-notifier` plugin is present, startup notifications.

Names by boundary: npm package = `@ddtcorex/dsh-maestro-remote`; three Cordis patch rows in `cordis.patch.yml`: `dsh-maestro-remote-rpc` (channel `/dsh-maestro-remote`), `dsh-maestro-tunnel` and `maestro-patch`. This package absorbed `dsh-maestro-patch`. It registers no tools (`ctx.tools.register` is never called); its surface is the `maestroTunnel` service, the RPC channel and the settings section.

Part of the Maestro Harness suite. Host half + client half (settings/slot UI).

## Layout

- `src/host/index.ts`: host `apply()`: wires tunnel + proxy + RPC (no tools).
- `src/host/tunnel.ts` — cloudflared tunnel lifecycle (start/stop/status, reversible via `ctx.effect`).
- `src/host/remote-proxy.ts` — the remote proxy handler.
- `src/host/startup-notify.ts` — schedules the protected "DSH web is ready" update via the optional
  `maestroNotifier` service (published by `@ddtcorex/dsh-maestro-notifier`); transport only — the
  message text stays here, delivery goes through the pluggable provider registry.
- `src/host/pin-store.ts`: reads and rotates the PIN and the LAN PIN, stored as files under `~/.dsh/dsh-maestro-remote/` (`pin` and `pin-lan`; the old `token` and `token-lan` files are no longer read); `src/host/secure-compare.ts` does the constant-time comparison.
- `src/host/config-store.ts`: flat `MaestroUserConfig` adapter over the package's own store, plus the runtime sidecar for `lastTunnelRunning`.
- `src/host/store.ts`: this package's own settings store (domain `tunnel`, flat-key map for `tunnel.*` plus `RUNTIME_KEYS`). Its document is `~/.dsh/dsh-maestro-remote/settings.json`; on first load it migrates only the `tunnel` domain from the retired shared `~/.dsh/dsh-maestro-config/settings.json` (read-only, never written or deleted; an existing new file wins). Pinned by `tests/settings-migration.spec.ts` and `tests/independence.spec.ts`.
- `src/host/rpc.ts`: loopback RPC on `/dsh-maestro-remote`: the tunnel, proxy, PIN and config endpoints (`maestro.tunnelStart`, `maestro.tunnelStop`, `maestro.getPin`, `maestro.rotatePin`, `maestro.lanPin.*`, `maestro.getConfig`, `maestro.saveConfig`, ...).
- `src/host/access-log.ts`: size-rotated diagnostic access log of the remote proxy under `~/.dsh/dsh-maestro-remote/logs/`.
- `src/host/tunnel-watchdog.ts`: backoff retry policy that keeps restarting the tunnel while `lastTunnelRunning` is set.
- `src/host/serialized-writes.ts`: serializes the `lastTunnelRunning` writes so `start()` and `stop()` cannot interleave.
- `src/host/patch/` and `src/client/patch/`: the `maestro-patch` row (viewport, apple-touch-icon, connection loopback), absorbed from `dsh-maestro-patch`. It stays its own row so the patches work with the tunnel off.
- `src/client/index.tsx` + `src/client/remote/`: the `maestro-remote` settings section (id `maestro-remote`, order 31): Tunnel and LAN.
- `src/host/augment.d.ts` — local structural types (do NOT import from `deepseek-harness`).
- `tests/remote.test.ts` + `tests/startup-notify.test.ts` — vitest suites.

## Development

```sh
pnpm verify   # tsc --noEmit
pnpm test     # vitest run
pnpm build    # tsc host + tsc client + esbuild bundle (scripts/build-client.mjs) -> lib/ and lib/client.js
```

## Git workflow

- Default branch `master`. No direct commits to `master` — use `feat/<topic>` / `fix/<topic>` and a PR.
- Conventional commits, imperative mood (`feat(remote): ...`, `fix(remote): ...`).
- One TDD task = one commit; never commit while `pnpm verify` is red.
- **Always request approval before merge or release:** never merge a PR/MR or publish a release (`git tag`/`pnpm publish`/`gh release`) without an explicit human approval — request review (`gh pr ready` / `gh pr request-review` / ask in chat) and wait for `APPROVED`. This applies to every `master` merge and every `vX.Y.Z` tag (see `docs/PUBLIC_REPO_CHECKLIST.md` §2/§8).

## Conventions

- **Secrets** — compare PINs/tokens with `secure-compare.ts` (constant-time); never log or echo a PIN/token. No real tokens in tests or fixtures.
- **Tunnel lifecycle** — every process/socket/timer must be reversible: register in `ctx.effect(...)` and return a disposer that tears the tunnel down.
- **Host/client split** — network + process work in the host; the client only renders status/settings via slots and calls host RPC with lossless JSON.
- Keep the config/pin storage consistent with the other `dsh-maestro-*` packages' atomic-store conventions; this package depends on and imports no other `dsh-maestro-*` package (`tests/independence.spec.ts`).

## Validation

`pnpm verify` + `pnpm test` green before any success claim. Run `pnpm build` before `pnpm test` on a clean tree: `tests/client-loader-id.spec.ts` and `tests/row-addressing.spec.ts` read `lib/` and fail without it (verified on master, not caused by any recent change). A tunnel feature must be validated live (a real tunnel start/stop + proxy round-trip), not just via unit tests.

- **Auto merge exception:** a merge may proceed without a per merge approval only when the verification loop CLI's `decide` returned `merge` for the current HEAD, with effective mode full, an owner grant for the diff's change class in this repo, every floor passed and real CI green. Tags, publishes and releases stay human approved. A merge that deploys to production may proceed only under the same `decide` verdict, effective mode full, owner grant for the diff's change class, every floor passed and real CI green. Every auto merge is recorded in the loop's review queue.
