# @ddtcorex/dsh-maestro-remote

Remote access plugin for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness):
it runs a named Cloudflare tunnel so a DSH session can be reached from outside the machine
through DSH 0.3.x **native remote access**.

Part of the Maestro Harness suite (`dsh-maestro-*`). Three Cordis patch rows:
`dsh-maestro-remote-rpc` (loopback RPC), `dsh-maestro-tunnel` (the named tunnel provider)
and `maestro-patch` (the host BlockAssembler restore patch).

## What it provides

- **Named tunnel lifecycle** (`maestroTunnel` service): start/stop/status of a cloudflared
  named tunnel with a single ingress to the `dsh web` port, auto-restore of a previously
  running tunnel on boot, and a Settings section (hostname, status, Start/Stop, Refresh).
- **Startup notification**: when the tunnel is ready (boot restore or manual Start), the
  optional `dsh-maestro-notifier` plugin sends the native token login URL over Telegram.

## Native setup

Access, sign-in and device pairing come from DSH native remote access; the plugin does not
run a proxy, a PIN gate or a LAN listener. Local access stays loopback; other devices use
the tunnel.

1. Point the named tunnel ingress at the `dsh web` port (3082 on the harness machines):

   ```yaml
   tunnel: <tunnel-id>
   credentials-file: <path-to-credentials.json>
   ingress:
     - hostname: dsh.example.com
       service: http://127.0.0.1:3082
     - service: http_status:404
   ```

2. In the machine profile (`~/.dsh/profiles/web/cordis.patch.yml`), advertise the tunnel
   hostname and trust it:

   ```yaml
   - id: web-runtime
     config:
       publicUrl: https://dsh.example.com/
   - id: connection
     config:
       trustedHosts:
         - dsh.example.com
   ```

   Restate the row's other keys when editing the profile. Without `publicUrl` and
   `trustedHosts`, the tunnel hostname is not trusted and the Settings card reports the
   missing configuration.

3. The plugin reads the native launch-token login link from the host's `webserver/entry-url`
   entries and sends it in the tunnel-ready Telegram message. The token is never logged,
   persisted or written to the plugin settings store; it stays valid until `dsh web`
   restarts.

## Settings

Config persists through this package's **own settings store** (`src/host/store.ts`),
reading and writing the namespaced document `~/.dsh/dsh-maestro-remote/settings.json`
(domain `tunnel`) through a flat `MaestroUserConfig` adapter, see
`src/host/config-store.ts`. On first load, when that file is absent, the store migrates
only the `tunnel` domain from the retired shared `~/.dsh/dsh-maestro-config/settings.json`
(read-only; the old file is never written or deleted) and an existing new file always
wins. This package does not depend on a published settings library or on another
`dsh-maestro-*` package. Machine runtime state (`lastTunnelRunning`) deliberately lives in
this package's own sidecar (`~/.dsh/dsh-maestro-remote/runtime.json`) so editing settings
can never silently flip tunnel state.

Retired settings keys (`mode`, `proxyPort`, `proxyHost`, `lanPort`, `lanHost`,
`lanPinEnabled`, `pinSessionTtlHours`) already present in an existing settings file are
ignored and left untouched.

## Requirements

- Node.js `^24.22.3 || >=26.13.1` and pnpm 11+.
- DSH 0.3.x only: `engines.dsh` and the `@deepseek-ai/dsh-client-*` peers are `>=0.3.0-0 <0.4.0-0`, and the cordis peer is `~4.2.0`.
- `cloudflared` on PATH.

## Install

```sh
dsh plugin --profile web add @ddtcorex/dsh-maestro-remote
```

The package ships its own `cordis.patch.yml`, applied automatically. It includes a
`connection` entry that declares `webServer` so `rpc.handle` can register its channel.
Do not copy it into the profile patch, and do not add the rows by hand (duplicate ids
crash the loader). Restart `dsh web` after install.

To get an exact release instead of whatever the package manager resolves, pin it:
`dsh plugin --profile web add @ddtcorex/dsh-maestro-remote@<version>`.

Installed with `link:` from a checkout? After every `git pull`, run `pnpm install && pnpm build`
(`lib/` is gitignored) and restart `dsh web`.

## Development

```sh
pnpm install
pnpm verify   # tsc --noEmit
pnpm test     # vitest run
pnpm build    # tsc host + tsc client + esbuild bundle -> lib/ and lib/client.js
```

A tunnel change must be validated live (real tunnel start/stop and native sign-in through
the tunnel hostname), not just by unit tests — see AGENTS.md.

## License

MIT
