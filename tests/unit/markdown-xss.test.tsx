import React from 'react'
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { MarkdownText } from '@/components/shared/MarkdownText'

describe('MarkdownText XSS & Table Rendering Safety', () => {
  it('rejects javascript: links including mixed-case and obfuscated schemes', () => {
    const samples = [
      '[Click me](javascript:alert(1))',
      '[Click me](JaVaScRiPt:alert(1))',
      '[Click me](  javascript:alert(1)  )',
    ]

    for (const md of samples) {
      const { container } = render(<MarkdownText content={md} />)
      expect(container.querySelector('a')).toBeNull()
      expect(container.textContent).toContain('Click me')
      expect(container.innerHTML.toLowerCase()).not.toContain('href=')
    }
  })

  it('rejects data:, vbscript:, and protocol-relative links', () => {
    const samples = [
      '[Data](data:text/html,<script>alert(1)</script>)',
      '[VB](vbscript:msgbox(1))',
      '[ProtoRel](//evil.example.com/phish)',
      '[Backslash](/\\evil.example.com)',
    ]

    for (const md of samples) {
      const { container } = render(<MarkdownText content={md} />)
      expect(container.querySelector('a')).toBeNull()
    }
  })

  it('allows https:, http:, mailto:, and single-leading-slash relative links', () => {
    const md =
      '[Docs](https://planora.app) [Legacy](http://example.com) [Email](mailto:hi@planora.app) [Trip](/plans/123)'
    const { container } = render(<MarkdownText content={md} />)
    const links = Array.from(container.querySelectorAll('a'))

    expect(links).toHaveLength(4)

    expect(links[0].getAttribute('href')).toBe('https://planora.app')
    expect(links[0].getAttribute('target')).toBe('_blank')
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')

    expect(links[1].getAttribute('href')).toBe('http://example.com')
    expect(links[1].getAttribute('target')).toBe('_blank')
    expect(links[1].getAttribute('rel')).toBe('noopener noreferrer')

    expect(links[2].getAttribute('href')).toBe('mailto:hi@planora.app')
    expect(links[2].getAttribute('target')).toBeNull()

    expect(links[3].getAttribute('href')).toBe('/plans/123')
    expect(links[3].getAttribute('target')).toBeNull()
  })

  it('renders raw HTML tags as plain escaped text rather than DOM nodes', () => {
    const md = 'Hello <script>alert(1)</script> and <img src=x onerror=alert(1)>'
    const { container } = render(<MarkdownText content={md} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<script>alert(1)</script>')
  })

  it('renders <br> inside table cells as real <br> elements, not literal text', () => {
    const md = `
| Day<br/>Slot | Highlights |
|---|---|
| Morning<br>09:00 | **Fushimi Inari**<br />Hike early |
`
    const { container } = render(<MarkdownText content={md} />)
    const header = container.querySelector('th')
    expect(header?.querySelectorAll('br')).toHaveLength(1)
    expect(header?.textContent).not.toContain('<br')

    const cells = container.querySelectorAll('tbody td')
    expect(cells[0].querySelectorAll('br')).toHaveLength(1)
    expect(cells[0].textContent).not.toContain('<br')

    expect(cells[1].querySelectorAll('br')).toHaveLength(1)
    expect(cells[1].querySelector('strong')?.textContent).toBe('Fushimi Inari')
    expect(cells[1].textContent).not.toContain('<br')
  })

  it('wraps tables in an overflow-x-auto container and applies column alignments', () => {
    const md = `
| Left | Center | Right |
|:---|:---:|---:|
| A | B | C |
`
    const { container } = render(<MarkdownText content={md} />)
    const table = container.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.parentElement?.className).toContain('overflow-x-auto')

    const headers = container.querySelectorAll('th')
    expect(headers[0].className).toContain('text-left')
    expect(headers[1].className).toContain('text-center')
    expect(headers[2].className).toContain('text-right')
  })

  it('returns null for empty content', () => {
    const { container } = render(<MarkdownText content="" />)
    expect(container.innerHTML).toBe('')
  })
})
