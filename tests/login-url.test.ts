import { describe, expect, it } from 'vitest'
import { findTokenLoginUrl, type Entry } from '../src/host/login-url.ts'

const BASE = 'https://dsh.example.com/'

function entry(url: string): Entry {
  return { label: 'dsh web', url }
}

describe('findTokenLoginUrl', () => {
  it('picks the entry with the same origin and pathname carrying one token', () => {
    const entries: Entry[] = [
      { label: 'docs', url: 'https://docs.example.com/?token=wrong-host' },
      { label: 'plain', url: 'https://dsh.example.com/' },
      entry('https://dsh.example.com/?token=abc'),
    ]
    expect(findTokenLoginUrl(BASE, entries)).toBe('https://dsh.example.com/?token=abc')
  })

  it('rejects an entry on another origin', () => {
    expect(findTokenLoginUrl(BASE, [entry('https://other.example.com/?token=abc')])).toBeUndefined()
    expect(findTokenLoginUrl(BASE, [entry('http://dsh.example.com/?token=abc')])).toBeUndefined()
  })

  it('rejects an entry on another pathname', () => {
    const base = 'https://dsh.example.com/app/'
    expect(findTokenLoginUrl(base, [entry('https://dsh.example.com/?token=abc')])).toBeUndefined()
    expect(findTokenLoginUrl(base, [entry('https://dsh.example.com/app/?token=abc')])).toBe(
      'https://dsh.example.com/app/?token=abc',
    )
  })

  it('rejects zero token parameters', () => {
    expect(findTokenLoginUrl(BASE, [entry('https://dsh.example.com/')])).toBeUndefined()
  })

  it('rejects two token parameters', () => {
    expect(
      findTokenLoginUrl(BASE, [entry('https://dsh.example.com/?token=a&token=b')]),
    ).toBeUndefined()
  })

  it('rejects an empty token value', () => {
    expect(findTokenLoginUrl(BASE, [entry('https://dsh.example.com/?token=')])).toBeUndefined()
    expect(findTokenLoginUrl(BASE, [entry('https://dsh.example.com/?token')])).toBeUndefined()
  })

  it('ignores unparseable URLs', () => {
    expect(findTokenLoginUrl('not a url', [entry('https://dsh.example.com/?token=abc')])).toBeUndefined()
    expect(findTokenLoginUrl(BASE, [entry('not a url')])).toBeUndefined()
  })
})
