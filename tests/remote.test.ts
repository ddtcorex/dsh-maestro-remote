import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const patch = readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

describe('dsh-maestro-remote', () => {
  it('has cordis patch with maestro-remote id', () => {
    expect(patch).toContain('maestro-remote');
  });

  it('has tunnel.ts copied', () => {
    expect(existsSync(resolve(root, 'src/host/tunnel.ts'))).toBe(true);
  });

  it('package.json has correct dsh metadata', () => {
    expect(pkg.name).toBe('@ddtcorex/dsh-maestro-remote');
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml');
    const declaresClient = pkg.dsh?.client !== undefined;
    expect(declaresClient).toBe(Boolean(pkg.exports?.['./client']));
    if (declaresClient) {
      expect(pkg.dsh.client.platform).toBe('web');
      expect(pkg.dsh.client.inject).toEqual(expect.arrayContaining([
        '@deepseek-ai/dsh-client-connection',
        '@deepseek-ai/dsh-client-ui-slots',
      ]));
    }
  });
});

describe('cordis.patch.yml row wiring', () => {
  it('loads the rpc entry, the tunnel provider and the host patch shim', () => {
    // The rpc row is addressed by the bare package name, not the lib/index.js
    // subpath it resolves to. The client module scan resolves each row name to a
    // package root, and a package whose rows are all subpaths has none, so it is
    // skipped as "not a client row": lib/client.js is never served and the
    // settings section vanishes with no boot error naming a cause.
    expect(patch).toContain("name: '@ddtcorex/dsh-maestro-remote'");
    expect(patch).toContain("name: '@ddtcorex/dsh-maestro-remote/lib/tunnel.js'");
    // The host BlockAssembler patch keeps its own row so it still works with
    // the tunnel off, which a row folded into the tunnel provider could not
    // guarantee.
    expect(patch).toContain("name: '@ddtcorex/dsh-maestro-remote/lib/patch/index.js'");
    expect(patch).toContain('id: maestro-patch');
    // The remaining rows import deep subpaths, so the exports map must expose ./lib/*.
    expect(pkg.exports['./lib/*']).toBe('./lib/*');
  });
});

describe('named-tunnel-only plugin', () => {
  it('keeps no quick-tunnel, proxy or PIN path in the host sources', () => {
    const tunnel = readFileSync(resolve(root, 'src/host/tunnel.ts'), 'utf8');
    const rpc = readFileSync(resolve(root, 'src/host/rpc.ts'), 'utf8');
    expect(tunnel).not.toContain('startQuickTunnel');
    expect(tunnel).not.toContain('remote-proxy');
    expect(tunnel).not.toContain('pin-store');
    expect(rpc).not.toContain('getPin');
    expect(rpc).not.toContain('rotatePin');
    expect(rpc).not.toContain('proxyStatus');
  });

  it('plugin card description drops the retired PIN, LAN and quick claims', () => {
    const locale = JSON.parse(readFileSync(resolve(root, 'locale/en.json'), 'utf8'));
    const description = String(locale.meta?.description ?? '');
    expect(description.trim()).not.toBe('');
    expect(description).not.toMatch(/\bPIN\b|\bLAN\b|\bquick\b/i);
  });
});
