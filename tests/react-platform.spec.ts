import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Guards the client platform this package compiles against.
 *
 * DSH 0.2.3-alpha.3 runs the Web client on React 19.3 and no longer supports React 18
 * (upgrade guide `v0.2.3-alpha.2/react-19-client-runtime`): client plugins receive React 19
 * from the browser module table, and `react`, `react-dom` and the `react/jsx-runtime` stay
 * external in the browser build. The runtime agreement is therefore invisible in the bundle:
 * a plugin left on `@types/react` 18 keeps typechecking green while the code it compiles is
 * never exercised against the React the host ships. This test pins the declared platform to
 * 19 and keeps each type package in step with the runtime package it describes.
 *
 * Structural on purpose, like `dsh-peer-range.spec.ts`: no semver dependency, no comparator
 * to get subtly wrong.
 */
const here = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
  devDependencies?: Record<string, string>
}

const REQUIRED_MAJOR = '19'

function dev(name: string): string {
  const range = manifest.devDependencies?.[name]
  expect(range, `${name} must be a devDependency`).toBeTypeOf('string')
  return String(range)
}

function majorOf(range: string): string {
  return range.replace(/^[\^~><=\s]+/, '').split('.')[0]
}

describe('client platform', () => {
  it('declares React 19 at runtime (react and react-dom)', () => {
    for (const name of ['react', 'react-dom']) {
      const range = dev(name)
      expect(range.startsWith('^'), `${name} must use a caret range, got ${range}`).toBe(true)
      expect(majorOf(range), `${name} must be major ${REQUIRED_MAJOR}, got ${range}`).toBe(REQUIRED_MAJOR)
    }
  })

  it('declares the matching React 19 type packages', () => {
    for (const name of ['@types/react', '@types/react-dom']) {
      const range = dev(name)
      expect(range.startsWith('~'), `${name} must use a tilde range, got ${range}`).toBe(true)
      expect(majorOf(range), `${name} must be major ${REQUIRED_MAJOR}, got ${range}`).toBe(REQUIRED_MAJOR)
    }
  })

  it('keeps each type package on the same major as the runtime package it describes', () => {
    expect(majorOf(dev('@types/react'))).toBe(majorOf(dev('react')))
    expect(majorOf(dev('@types/react-dom'))).toBe(majorOf(dev('react-dom')))
  })
})
