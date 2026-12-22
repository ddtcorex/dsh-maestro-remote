# AGENTS.md — dsh-maestro-remote

> `CLAUDE.md` at the repo root is a symlink to `AGENTS.md`. Claude Code follows the same rule set as Codex CLI. Only edit `AGENTS.md` — never edit `CLAUDE.md` directly or replace the symlink with a copy.

## Purpose

Remote-access tunneling plugin for the DeepSeek Harness (DSH): runs a named cloudflared tunnel to the `dsh web` port behind DSH 0.3.x native remote access, and, when the optional `dsh-maestro-notifier` plugin is present, sends the native token login URL on tunnel ready.

Names by boundary: npm package = `@ddtcorex/dsh-maestro-remote`; three Cordis patch rows in `cordis.patch.yml`: `dsh-maestro-remote-rpc` (channel `/dsh-maestro-remote`), `dsh-maestro-tunnel` and `maestro-patch` (host BlockAssembler restore). It registers no tools (`ctx.tools.register` is never called); its surface is the `maestroTunnel` service, the RPC channel and the settings section.

Part of the Maestro Harness suite. Host half + client half (settings/slot UI).

## Layout

- `src/host/index.ts`: host `apply()`: wires RPC to the tunnel service (no tools).
- `src/host/tunnel.ts` — named cloudflared tunnel lifecycle (start/stop/status, boot restore, watchdog, reversible via `ctx.effect`).
- `src/host/startup-notify.ts` — sends the protected "DSH web is ready" update with the native token login URL via the optional `maestroNotifier` service (published by `@ddtcorex/dsh-maestro-notifier`); transport only — delivery goes through the pluggable provider registry.
- `src/host/login-url.ts` — pure lookup of the native launch-token entry from `webserver/entry-url`.
- `src/host/config-store.ts`: flat `MaestroUserConfig` adapter over the package's own store, plus the runtime sidecar for `lastTunnelRunning`.
- `src/host/store.ts`: this package's own settings store (domain `tunnel`, flat-key map for `tunnel.*` plus `RUNTIME_KEYS`). Its document is `~/.dsh/dsh-maestro-remote/settings.json`; on first load it migrates only the `tunnel` domain from the retired shared `~/.dsh/dsh-maestro-config/settings.json` (read-only, never written or deleted; an existing new file wins). Pinned by `tests/settings-migration.spec.ts` and `tests/independence.spec.ts`.
- `src/host/tunnel-validator.ts`: validates the `tunnel` domain (`id`, `hostname`, `credentialsFile`); retired proxy/PIN/LAN keys are ignored so a legacy file still loads.
- `src/host/rpc.ts`: loopback RPC on `/dsh-maestro-remote`: `maestro.status`, `maestro.tunnelStart`, `maestro.tunnelStop`, `maestro.getConfig`, `maestro.saveConfig` (savable keys: `id`, `credentialsFile`, `hostname`).
- `src/host/tunnel-watchdog.ts`: backoff retry policy that keeps restarting the tunnel while `lastTunnelRunning` is set.
- `src/host/serialized-writes.ts`: serializes the `lastTunnelRunning` writes so `start()` and `stop()` cannot interleave.
- `src/host/patch/` and `src/client/patch/`: the `maestro-patch` row (BlockAssembler restore; viewport, apple-touch-icon, connection loopback), absorbed from `dsh-maestro-patch`. It stays its own row so the patches work with the tunnel off.
- `src/client/index.tsx` + `src/client/remote/`: the `maestro-remote` settings section (id `maestro-remote`, order 31): named tunnel hostname, status and actions.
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
- **Always request approval before merge or release:** never merge a PR/MR or publish a release (`git tag`/`pnpm publish`/`gh release`) without an explicit human approval — request review (`gh pr ready` / `gh pr request-review` / ask in chat) and wait for `APPROVED`. This applies to every `master` merge and every `vX.X.X` tag (see `docs/PUBLIC_REPO_CHECKLIST.md` §2/§8).

## Conventions

- **Secrets** — the native launch-token login URL is an owner credential: never log it, persist it or copy it into the plugin store. No real tokens in tests or fixtures; use placeholders such as `example.com`.
- **Tunnel lifecycle** — every process/socket/timer must be reversible: register in `ctx.effect(...)` and return a disposer that tears the tunnel down.
- **Host/client split** — network + process work in the host; the client only renders status/settings via slots and calls host RPC with lossless JSON.
- Keep the config storage consistent with the other `dsh-maestro-*` packages' atomic-store conventions; this package depends on and imports no other `dsh-maestro-*` package (`tests/independence.spec.ts`).

## Validation

`pnpm verify` + `pnpm test` green before any success claim. Run `pnpm build` before `pnpm test` on a clean tree: `tests/client-loader-id.spec.ts` and `tests/row-addressing.spec.ts` read `lib/` and fail without it (verified on master, not caused by any recent change). A tunnel feature must be validated live (a real tunnel start/stop and native sign-in through the tunnel hostname), not just via unit tests.

- **Auto merge exception:** a merge may proceed without a per merge approval only when the verification loop CLI's `decide` returned `merge` for the current HEAD, with effective mode full, an owner grant for the diff's change class in this repo, every floor passed and real CI green. Tags, publishes and releases stay human approved. A merge that deploys to production may proceed only under the same `decide` verdict, effective mode full, owner grant for the diff's change class, every floor passed and real CI green. Every auto merge is recorded in the loop's review queue.
