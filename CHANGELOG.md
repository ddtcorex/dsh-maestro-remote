# Changelog

## [Unreleased]

## [0.9.0] - 2026-12-27

### Changed

- Support DSH 0.4.x beside 0.3.x: `engines.dsh` and every `@deepseek-ai/dsh-*` peer are `>=0.3.0-0 <0.5.0-0`, the cordis peer is `~4.2.0 || ~4.3.0`, and devDependencies type-check against DSH 0.4.0-rc.1 and cordis 4.3.0.

### Breaking

- Remote access now uses DSH 0.3.x native remote access. The plugin keeps only the named cloudflared tunnel, with its single ingress pointed at the `dsh web` port; the remote proxy, PIN gate, LAN proxy, quick tunnel, PIN/LAN settings and the `maestro.getPin`, `maestro.rotatePin`, `maestro.lanPin.*` and `maestro.proxyStatus` RPC endpoints are removed. The plugin reads and writes only its own `~/.dsh/dsh-maestro-remote/settings.json`; the old shared-store migration and the retired config keys are gone, so an existing install needs its tunnel identity written there. Set `web-runtime.publicUrl` and `connection.trustedHosts` in each machine profile and point the tunnel ingress at the `dsh web` port (3082 on the harness machines).

## [0.8.0] - 2026-12-22

### Changed

- The remote settings now live in this package's own file `~/.dsh/dsh-maestro-remote/settings.json` (domain `tunnel`), with a first-load migration of only the `tunnel` domain from the retired shared `~/.dsh/dsh-maestro-config/settings.json` (read-only; the old file is never written or deleted; an existing new file wins). The store is an ordinary source file (`src/host/store.ts`) instead of a vendored copy, keeps only the `tunnel.*` flat-key entries, and the vendored-store generator (`scripts/vendor-store.mjs`) is removed. Pinned by `tests/settings-migration.spec.ts` and `tests/independence.spec.ts`.
- The settings section heading reads `Maestro Remote`, matching its tab label.

## [0.7.0] - 2026-12-18

### Breaking

- Support only DSH 0.3.x: the `@deepseek-ai/dsh-client-connection` and `@deepseek-ai/dsh-client-ui-slots` peers and `engines.dsh` are `>=0.3.0-0 <0.4.0-0`, the `@deepseek-ai/cordis` peer is `~4.2.0`, and `engines.node` is `^24.22.3 || >=26.13.1`. DevDependencies type-check against 0.3.0-rc.4. DSH 0.1.x and 0.2.x are no longer supported.

### Fixed

- Startup and PIN-rotation notifications omit the explicit Telegram target so the `maestroNotifier` service resolves its configured target; remote no longer reads the `notifier` settings domain.
- The quick tunnel rejects a missing `cloudflared` binary with an actionable "not installed on PATH" message.

### Removed

- The dead welcome-store patch (`src/client/patch/patches/welcome.ts`) and its client call.
- The `cloudflared` auto-downloader (`src/host/cloudflared-fetch.ts`) and its `downloading` tunnel phase; `cloudflared` must be on PATH.
- The QR claims from the package description and README; access is PIN-only.
- The unused `requiresRestart` field on `maestro.lanPin.setEnabled`, the stale comments it carried, and the source-checkout resolution path in the BlockAssembler locator.
- The PIN gate no longer exempts `/hooks/gitlab-mr`, `/hooks/gitlab-mr/trigger` or the
  supervisor resume RPC: the review webhook receiver and core auto-resume are retired, so those
  paths had no handler. The `gateExemptPathPrefixes` proxy option is gone with them.
- The vendored settings store no longer maps the review service's flat keys (re-vendored from
  dsh-maestro-core).

## [0.6.3] - 2026-11-29

### Changed

- The client platform follows DSH 0.2.3-alpha.3: `react` and `react-dom` are `^19.3.1` and `@types/react` and `@types/react-dom` are `~19.3`. The browser bundle is unchanged: `react` stays external and resolves from the host's module table, which now ships React 19.3.
- `@deepseek-ai/dsh-client-connection` and `@deepseek-ai/dsh-client-ui-slots` are declared devDependencies at `0.2.3-alpha.3`. They used to arrive as auto-installed peers pinned at `0.1.1-rc.2`, so the typecheck described an API many releases behind the host.
- `tests/react-platform.spec.ts` pins the platform, so a downgrade fails the suite.

## [0.6.2] - 2026-11-26

### Added

- Plugin manager display metadata: `locale/en.json` with the row title and description, a 36x36 icon in the DSH artwork convention, and the manifest `icon` field, locale export and packaging entries the manager reads without activating the plugin. `tests/plugin-meta.spec.ts` pins the host reader's rules.

### Changed

- The package description reads with a colon instead of an em dash.

## [0.6.1] - 2026-10-28

### Fixed

- **The BlockAssembler restore patches the packaged dsh runtime.** On a packaged install `@deepseek-ai/dsh-llm` lives in the runtime's own node_modules, outside a `link:` plugin's require graph, so the tool-call id/name restore fell through to a checkout source path and patched a module instance the agent loop never uses. It now resolves dsh-llm from the running dsh entry first and logs the path it used at boot (`[maestro-patch] BlockAssembler restore installed via ...`), or warns when no class resolves.

## [0.6.0] - 2026-10-10

### Removed

- **Stale `quickTarget` setting.** Nothing in the tunnel or proxy read it. The `'webhook'` value, the config field, the validator check and the Settings RPC allow-list entry are gone. The vendored key map still lists the key, so a stored value is simply ignored.
- **Dead assembler patch candidates.** The patch no longer probes `lib/assembler.js` (the built harness bundles the class into `lib/index.js`) or a path relative to the plugin that never matched a real layout.
- **Legacy PIN fallback.** The PIN store no longer reads or migrates the old `token` and `token-lan` files. A machine that has only those legacy files and no `pin` / `pin-lan` now gets a freshly generated PIN on first read. Existing `pin` and `pin-lan` files are unaffected, and legacy files are left on disk untouched.

### Fixed

- **Connection row injects webStartup.** DSH 0.2.1-alpha.x removed the webRuntime service; a connection entry still injecting it waits for a service that never mounts and dsh web never boots.

## [0.5.3] - 2026-10-07

### Fixed

- **RPC rows activate on DSH 0.2.x.** The bundle patch declares `webServer` on the `connection` entry, so rows that call `rpc.handle` no longer fail with `cannot get property "webServer" without inject` and their channels no longer answer 405.
- **Settings RPC reachable.** The `remote-rpc` row waits for `maestroTunnel`, fixing HTTP 405 on Settings > Maestro Remote.
- **PIN login works.** The tunnel reads `connection` through a nested inject, so a correct PIN mints the dsh cookie instead of answering 401.

## [0.5.2] - 2026-10-06

### Fixed

- **Phone layout.** Every settings field fills the row width, with or without a Save button (the button stays on the same row), and a row whose control is a single checkbox keeps its label left and a 44px tap target right on one line instead of a lone box under the label.

## [0.5.1] - 2026-10-06

### Fixed

- **Settings fields share one box.** The host's own `ConfigField` declaration plus a 44px touch floor, replacing a 32px field that disagreed with the other Maestro sections.

## [0.5.0] - 2026-10-05

### Security

- **The `tunnel` domain is validated on every write.** The store accepts a write
  to an unregistered domain as-is, and this package registered no validator, so
  the only checks that ran were inside one RPC handler's `saveTunnelConfig`. The
  other writers reached the same domain unchecked — `maestro.lanPin.setEnabled`
  writes it directly (correctly, since `lanPinEnabled` is deliberately not in
  the Settings card's SAVABLE set, and therefore also unvalidated), and the
  tunnel-profile applier rewrites the whole domain after every harness sync.
  Both feed the proxy, the cloudflared controller and the PIN gate at boot.
  Registered from both rows that write it, so the first write from either is
  already checked.


### Changed

- **`dsh-maestro-patch` is absorbed as this package's `maestro-patch` row.**
  The zero-fork shim (viewport, apple-touch-icon, connection loopback,
  welcome) now lives at `src/host/patch/` and `src/client/patch/` and keeps its
  own row on purpose: the patches must work with the tunnel off, which a row
  folded into the tunnel provider could not guarantee. There is no
  `docs/history/patch.md` because that repository never carried a
  `CHANGELOG.md` — this entry is its whole history record.
- **The settings store is embedded, not depended on.** `src/host/vendor/store.ts`
  is a committed, hash-sealed copy generated by `dsh-maestro-core`'s
  `scripts/vendor-store.mjs`, and the `@ddtcorex/dsh-maestro-config-lib`
  dependency is gone. Core owns the store; this package owns the tunnel domain.
- **The tunnel and LAN PIN moved here from review.** The nine
  `maestro.tunnel*` / `maestro.lanPin*` endpoints and the nine settings keys
  review gave up now live on `/dsh-maestro-remote`, which review's stub row had
  declared but never served.
- **New settings section** `maestro-remote` (id `maestro-remote`, order 31).

### Fixed

- **One row is addressed by the bare package name.** All three rows were
  addressed by subpath, so the client module scan resolved no package root and
  classified this package as permanently not a client row: `lib/client.js` was
  never served and the settings section was absent with no boot error naming a
  cause.
- **The client bundle registers under this package's own name.**
  `scripts/build-client.mjs` was copied from a sibling and kept that sibling's
  loader id, so the bundle carried remote's code under
  `@ddtcorex/dsh-maestro-gateway`'s name. The id is now read from
  `package.json`.

## [0.4.0] - 2026-09-22

### Fixed

- **Require the config-lib that owns the shared store** — the declared range
  could not reach the release that moved the settings doc, so a registry
  install read the retired path (#54).

### Changed

- Follow `@ddtcorex/dsh-maestro-config-lib` to `^0.3.0` (#54) and the DSH
  `0.1.7-alpha.1` peer pins (#56).
- Declare package license, repository and Node engine range in the manifest
  (#53); correct the `lib/` build-output claim in the docs (#52).

## [0.3.0] - 2026-09-13

### Added

- Configurable PIN session TTL, default 1 day (#48).
- Self-healing tunnel watchdog with backoff retry (#46).
- Rotated, age-pruned proxy access log (#45).

### Fixed

- **The LAN PIN gate is usable** — login and the gate now choose the governing
  PIN with the same host-class predicate and mint class-specific cookies
  (`maestro_pin` / `maestro_lan_pin`), so the advertised LAN URL + LAN PIN
  pair can actually produce a cookie the gate accepts; the card also advertises
  the LAN listener URL instead of the public one (#49, #50).
- Declare row `inject` for the rpc row on DSH 0.1.5 (#47).

## [0.2.2] - 2026-09-06

### Fixed

- **Stale `dsh-auth` cookie after a `dsh web` restart** — when the signing secret rotates on restart, a returning browser's `dsh-auth-*` cookie becomes invalid, and the proxy previously skipped `?token=` auto-mint whenever *any* `dsh-auth-*` cookie was present, causing a permanent 401 ("no session initialized") through the tunnel. The proxy now auto-recovers: on a 401 for a GET/HEAD index request it retries with `?token=` (stripping only the stale `dsh-auth-*` cookie), and on any other 401 or a rejected WebSocket upgrade it clears the stale cookie via `Set-Cookie` (#43).

## [0.2.1] - 2026-09-02

### Fixed

- **Deployment error for custom ports** — suppress deploymentError for explicit custom ports (#41).
- **Maestro PWA & branding** — favicon/manifest/title (#40).


## [0.2.0] - 2026-09-02

### Added

- Local LAN PIN gate on the canonical `:3080` (spec 2026-09-02 local-pin-gate): the LAN proxy owns `:3080` behind the maestro PIN, the raw webserver moves off it, and the whole LAN is gated with the single public PIN (`lanPort`/`lanHost`/`lanPinEnabled` settings, mapped through `dsh-maestro-config-lib` 0.1.4).
- Fail-closed deployment contract: when the webserver is not on `:3080` and `lanPort` is unset, `ProxyStatus.deploymentError` is surfaced instead of silently serving a topology with a dead canonical URL.

All notable changes to this project are documented in this file. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.4] - 2026-09-02

### Fixed

- **Models/settings surfaces now work through the tunnel and LAN proxy.**
  The DSH browser client keys settings persistence to
  `ctx.remote.$host.isLoopback`, which it derives from the page hostname — a
  public tunnel or LAN hostname was never loopback, so the Settings → Models
  tab failed with "settings are unavailable in this browser". The proxy now
  declares `ClientTransportHooks.ownsHost` on every served HTML document
  (behind the existing PIN gate), restoring host-backed settings while leaving
  fetch/RPC and module loading untouched (PR #36).

## [0.1.3] - 2026-09-02

### Changed

- **Startup Telegram notification** is now a single compact block: separator
  blank lines removed, so `Ready` / `PIN` / `Public URL` sit on consecutive
  rows (PR #34).
- Dependency refresh: `@deepseek-ai/*` → `0.1.2-alpha.2`, `cordis` → `4.0.2`
  (PR #33).

### Removed

- **LAN URL row** from the startup notification — the address was only usable
  from inside the same LAN and leaked a local IP into the message.
- **Proxy status block** (including the `⚠️ Proxy` failure lines) from the
  startup notification; the message now carries readiness, PIN and the public
  URL only.

## [0.1.0] - 2026-08-28

Initial release of `@ddtcorex/dsh-maestro-remote` — remote access plugin for
DeepSeek Harness: Cloudflare tunnel (quick or named) + LAN remote proxy, PIN-auth
with QR provisioning and startup Telegram notifications.

### Added

- **Tunnel lifecycle** (`maestroTunnel` service): start/stop/status of a
  cloudflared quick tunnel or a named tunnel (ingress `/hooks/*` → GitLab
  webhook, everything else → remote proxy), auto-restore of a previously running
  named tunnel on boot. Reversible via `ctx.effect` disposers.
- **Remote proxy**: request handler for the tunnel target with PIN auth
  (constant-time comparison via `secure-compare.ts`), reloadable config and LAN
  URL helpers.
- **cloudflared fetcher** (`cloudflared-fetch.ts`): resolves the binary from
  `PATH` or installs it into a cache dir.
- **Config / PIN stores** (`config-store.ts`, `pin-store.ts`): shared
  namespaced settings store (`~/.dsh/maestro/settings.json` via
  `@ddtcorex/dsh-maestro-config-lib`) for user config; per-package sidecar
  `runtime.json` for machine state (`lastTunnelRunning`).
- **Startup notification** (`startup-notify.ts`): schedules the protected
  "DSH web is ready" update via the optional `maestroNotifier` service
  (provided by `@ddtcorex/dsh-maestro-notifier`).
- **Loopback RPC** (`src/host/index.ts`): `/dsh-maestro-remote` channel
  (`authority: loopback`) with `status` endpoint.
- **Client half** (`client/`): settings + tunnel status UI via injected slots.

[0.1.3]: https://github.com/ddtcorex/dsh-maestro-remote/releases/tag/v0.1.3
[0.1.0]: https://github.com/ddtcorex/dsh-maestro-remote/releases/tag/v0.1.0
