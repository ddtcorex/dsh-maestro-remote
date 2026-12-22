// @vitest-environment jsdom
/**
 * The tunnel section as the shell mounts it.
 *
 * The fixture mirrors what the host ACTUALLY returns:
 *
 *   maestro.status    → { running, publicUrl, phase, errorMessage?, configWarning? }
 *   maestro.getConfig → the raw `domains.tunnel` NESTED domain:
 *                       { id, credentialsFile, hostname, ... }
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import * as React from 'react'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import { TunnelSettings } from '../src/client/remote/TunnelSettings.js'

const ALLOWED_ENDPOINTS = [
  'maestro.status',
  'maestro.getConfig',
  'maestro.tunnelStart',
  'maestro.tunnelStop',
  'maestro.saveConfig',
]

function rpc(over: Record<string, unknown> = {}, status: Record<string, unknown> = {}) {
  const calls: string[] = []
  const fn = vi.fn(async (endpoint: string, payload?: unknown) => {
    calls.push(endpoint)
    if (endpoint === 'maestro.status') {
      return { running: true, publicUrl: 'https://tunnel.example.com', phase: 'ready', ...status }
    }
    if (endpoint === 'maestro.getConfig') {
      return {
        id: 'a6a31b92-1111-2222-3333-444455556666',
        credentialsFile: '/home/user/.cloudflared/a6a31b92.json',
        hostname: 'tunnel.example.com',
      }
    }
    if (endpoint === 'maestro.tunnelStart' || endpoint === 'maestro.tunnelStop') return {}
    if (endpoint === 'maestro.saveConfig') return { hostname: (payload as { hostname?: string })?.hostname }
    return over[endpoint] ?? {}
  }) as any
  fn.calls = calls
  return fn
}

afterEach(cleanup)

describe('TunnelSettings', () => {
  it('reports the tunnel state the host actually reports', async () => {
    const { container } = render(<TunnelSettings rpcCall={rpc()} />)

    await waitFor(() => {
      expect(container.querySelector('[data-remote-status]')?.textContent).toMatch(/running/i)
    })
    expect(screen.queryByRole('button', { name: 'Start tunnel' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop tunnel' })).toBeInTheDocument()
  })

  it('shows a stopped tunnel as stopped', async () => {
    const call = vi.fn(async (endpoint: string) => {
      if (endpoint === 'maestro.status') return { running: false, phase: 'idle' }
      if (endpoint === 'maestro.getConfig') return {}
      return {}
    }) as any
    render(<TunnelSettings rpcCall={call} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Start tunnel' })).toBeInTheDocument()
    })
  })

  it('shows the hostname the host stores, under the key it stores it', async () => {
    render(<TunnelSettings rpcCall={rpc()} />)

    await waitFor(() => {
      expect((screen.getByLabelText('Public hostname') as HTMLInputElement).value).toBe('tunnel.example.com')
    })
  })

  it('saves the hostname under the key the host accepts', async () => {
    const call = rpc()
    render(<TunnelSettings rpcCall={call} />)

    const input = await screen.findByLabelText('Public hostname')
    await waitFor(() => {
      expect((input as HTMLInputElement).value).toBe('tunnel.example.com')
    })
    await fireEvent.change(input, { target: { value: 'other.example.com' } })
    await fireEvent.blur(input)

    await waitFor(() => {
      expect(call).toHaveBeenCalledWith('maestro.saveConfig', { hostname: 'other.example.com' })
    })
    expect(call).not.toHaveBeenCalledWith('maestro.saveConfig', { tunnelHostname: expect.anything() })
  })

  it('offers no control for PIN, PIN lifetime or LAN', async () => {
    const { container } = render(<TunnelSettings rpcCall={rpc()} />)

    await waitFor(() => {
      expect(screen.getByText('Public hostname')).toBeInTheDocument()
    })
    expect(container.querySelector('[data-remote-pin]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-remote-lan]')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/PIN/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/LAN/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Rotate/i })).not.toBeInTheDocument()
  })

  it('calls only the remaining configuration and tunnel endpoints', async () => {
    const call = rpc({ 'maestro.getPin': () => { throw new Error('must not be requested') } })
    render(<TunnelSettings rpcCall={call} />)

    await waitFor(() => {
      expect(screen.getByText('Public hostname')).toBeInTheDocument()
    })
    await fireEvent.blur(screen.getByLabelText('Public hostname'))

    for (const endpoint of call.calls) {
      expect(ALLOWED_ENDPOINTS, `unexpected endpoint ${endpoint}`).toContain(endpoint)
    }
    expect(call.calls).not.toContain('maestro.getPin')
  })

  it('names the machine profile in the hostname hint', async () => {
    render(<TunnelSettings rpcCall={rpc()} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Public hostname')).toBeInTheDocument()
    })
    expect(
      screen.getByText('Named tunnel hostname; it must equal the advertised URL in the machine profile.'),
    ).toBeInTheDocument()
  })

  it('never offers the machine-local fields', async () => {
    render(<TunnelSettings rpcCall={rpc()} />)

    await waitFor(() => {
      expect(screen.getByText('Public hostname')).toBeInTheDocument()
    })
    expect(screen.queryByLabelText(/lanPort/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/lanHost/i)).not.toBeInTheDocument()
  })

  it('draws the house pattern: badged header, status line, two-column rows', async () => {
    const { container } = render(<TunnelSettings rpcCall={rpc()} />)

    expect(container.querySelector('[data-maestro-logo]')).toBeInTheDocument()
    const status = container.querySelector('[data-remote-status]')
    expect(status).toBeInTheDocument()
    await waitFor(() => {
      expect(status?.textContent).toMatch(/running/i)
    })

    const rows = container.querySelectorAll('[data-remote-row]')
    expect(rows.length).toBeGreaterThanOrEqual(1)
    for (const row of rows) {
      expect(row.querySelector('[data-remote-row-text]')).toBeInTheDocument()
      expect(row.querySelector('[data-remote-control]')).toBeInTheDocument()
    }
  })

  it('renders the host configWarning when present', async () => {
    const warning =
      'The tunnel hostname is not the advertised URL. Set web-runtime.publicUrl to https://tunnel.example.com/ and connection.trustedHosts to tunnel.example.com in the machine profile.'
    const { container } = render(<TunnelSettings rpcCall={rpc({}, { configWarning: warning })} />)

    await waitFor(() => {
      expect(screen.getByText(warning)).toBeInTheDocument()
    })
    expect(container.querySelector('[data-remote-warning]')).toBeInTheDocument()
  })

  it('keeps its Start and Stop actions on their endpoints', async () => {
    const stopped = vi.fn(async (endpoint: string) => {
      if (endpoint === 'maestro.status') return { running: false, phase: 'idle' }
      if (endpoint === 'maestro.getConfig') return {}
      return {}
    }) as any
    const { unmount } = render(<TunnelSettings rpcCall={stopped} />)
    const start = await screen.findByRole('button', { name: 'Start tunnel' })
    start.click()
    await waitFor(() => expect(stopped).toHaveBeenCalledWith('maestro.tunnelStart', {}))
    unmount()
    cleanup()

    const running = rpc()
    render(<TunnelSettings rpcCall={running} />)
    const stop = await screen.findByRole('button', { name: 'Stop tunnel' })
    stop.click()
    await waitFor(() => expect(running).toHaveBeenCalledWith('maestro.tunnelStop', {}))
  })
})
