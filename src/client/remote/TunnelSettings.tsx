/**
 * Named tunnel access, the keys `dsh-maestro-remote` owns.
 *
 * Deliberately absent: retired `lanPort`, `lanHost`, PIN and lifetime keys.
 * They are machine-local or gone; a harness sync rewrites `domains.tunnel`
 * from the per-machine tunnel profile, so anything typed here for them would
 * be discarded without a word.
 */
import * as React from 'react'
import type { RpcCall } from '../index.js'
import { BrandBadge } from '../BrandMark.js'

/**
 * One setting, in the house pattern's two-column row: label and hint left,
 * control held right. `htmlFor`/`id` are what give the control its accessible
 * name.
 */
function Field(props: { id: string; label: string; hint?: React.ReactNode; children?: React.ReactNode }) {
  return React.createElement(
    'div',
    { 'data-remote-row': '' },
    React.createElement(
      'div',
      { 'data-remote-row-text': '' },
      React.createElement('label', { 'data-remote-label': '', htmlFor: props.id }, props.label),
      props.hint ? React.createElement('p', { 'data-remote-hint': '' }, props.hint) : null,
    ),
    React.createElement('div', { 'data-remote-control': '' }, props.children),
  )
}

export function TunnelSettings(props: { rpcCall: RpcCall }) {
  const { rpcCall } = props
  const [status, setStatus] = React.useState<any>(null)
  const [hostname, setHostname] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)

  const fail = React.useCallback((e: unknown) => {
    setNotice({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
  }, [])

  const refresh = React.useCallback(async () => {
    setBusy(true)
    try {
      const s = await rpcCall('maestro.status')
      setStatus(s)
      const cfg = await rpcCall('maestro.getConfig').catch(() => null)
      if (cfg) {
        // `maestro.getConfig` answers the raw NESTED `domains.tunnel`, whose
        // hostname key is `hostname`. `tunnelHostname` is the FLAT alias the
        // store's key map translates onto `tunnel.hostname`; reading it here
        // always missed, and writing it created a key nothing read back.
        if (typeof cfg.hostname === 'string') setHostname(cfg.hostname)
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }, [rpcCall, fail])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const save = React.useCallback(
    async (patch: Record<string, unknown>) => {
      setBusy(true)
      try {
        await rpcCall('maestro.saveConfig', patch)
        setNotice({ tone: 'ok', text: 'Saved.' })
        await refresh()
      } catch (e) {
        fail(e)
      } finally {
        setBusy(false)
      }
    },
    [rpcCall, refresh, fail],
  )

  const act = React.useCallback(
    async (endpoint: string, then?: () => void) => {
      setBusy(true)
      try {
        await rpcCall(endpoint, {})
        then?.()
      } catch (e) {
        fail(e)
      } finally {
        setBusy(false)
      }
    },
    [rpcCall, fail],
  )

  // `TunnelStatus` is { running, publicUrl, phase }.
  const running = status?.running === true
  const phase: string | undefined = typeof status?.phase === 'string' ? status.phase : undefined

  return React.createElement(
    'div',
    { 'data-remote-root': '' },
    // House header: badge, title, one-line status. The notice lives here so it
    // reports without pushing the rows down.
    React.createElement(
      'div',
      { 'data-remote-header': '' },
      React.createElement(BrandBadge as any, { style: { alignSelf: 'flex-start', marginTop: 2 } }),
      React.createElement(
        'div',
        { 'data-remote-heading': '' },
        React.createElement('h2', { 'data-remote-title': '' }, 'Maestro Remote'),
        React.createElement(
          'div',
          { 'data-remote-status': '' },
          notice
            ? React.createElement('p', { 'data-remote-notice': '', 'data-tone': notice.tone, role: 'status' }, notice.text)
            : React.createElement(React.Fragment, null,
                React.createElement('span', null,
                  running
                    ? (phase === 'ready' ? 'Tunnel running.' : `Tunnel ${phase ?? 'starting'}…`)
                    : (phase === 'error' ? `Tunnel error: ${status?.errorMessage ?? 'unknown'}` : 'Tunnel stopped.'),
                ),
                typeof status?.configWarning === 'string' && status.configWarning !== ''
                  ? React.createElement('p', { 'data-remote-warning': '', role: 'status' }, status.configWarning)
                  : null,
              ),
        ),
      ),
    ),

    React.createElement(
      'div',
      { 'data-remote-actions': '' },
      React.createElement('button', { type: 'button', disabled: busy, onClick: () => void refresh() }, 'Refresh'),
      running
        ? React.createElement('button', { type: 'button', disabled: busy, onClick: () => void act('maestro.tunnelStop', () => void refresh()) }, 'Stop tunnel')
        : React.createElement('button', { type: 'button', disabled: busy, onClick: () => void act('maestro.tunnelStart', () => void refresh()) }, 'Start tunnel'),
    ),

    Field({
      id: 'remote-tunnel-hostname',
      label: 'Public hostname',
      hint: 'Named tunnel hostname; it must equal the advertised URL in the machine profile.',
      children: React.createElement('input', {
        id: 'remote-tunnel-hostname',
        type: 'text',
        value: hostname,
        placeholder: 'dsh.example.com',
        disabled: busy,
        'data-remote-input': 'hostname',
        onChange: (e: any) => setHostname(e.target.value),
        // `hostname` is the key `maestro.getConfig` answers and the key the
        // tunnel reads. `tunnelHostname` is the store's FLAT alias; sending it
        // wrote `domains.tunnel.tunnelHostname`, which nothing reads back.
        onBlur: () => void save({ hostname }),
      }),
    }),
  )
}
