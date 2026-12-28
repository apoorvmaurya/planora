import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { safeJsonParse } from '@/lib/utils/jsonParser'

describe('LLM JSON Parser (safeJsonParse)', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warnSpy.mockRestore()
  })

  it('parses valid plain JSON objects and arrays', () => {
    expect(safeJsonParse('{"title":"Kyoto","days":5}')).toEqual({ title: 'Kyoto', days: 5 })
    expect(safeJsonParse('[1, 2, 3]')).toEqual([1, 2, 3])
  })

  it('extracts JSON wrapped in markdown fences with surrounding prose', () => {
    const input = `Sure! Here is your itinerary:
\`\`\`json
{
  "destination": "Osaka",
  "days": 3
}
\`\`\`
Enjoy your trip!`
    expect(safeJsonParse(input)).toEqual({ destination: 'Osaka', days: 3 })
  })

  it('extracts JSON from untyped markdown fences', () => {
    const input = `\`\`\`
{"stops":["Namba","Umeda"]}
\`\`\``
    expect(safeJsonParse(input)).toEqual({ stops: ['Namba', 'Umeda'] })
  })

  it('preserves strings containing escaped quotes, braces, and colons', () => {
    const input = `{
  "title": "Chef's \\"Omakase\\" Counter",
  "note": "Ask for {window} seat: arrives 18:30"
}`
    const parsed = safeJsonParse(input)
    expect(parsed.title).toBe('Chef\'s "Omakase" Counter')
    expect(parsed.note).toBe('Ask for {window} seat: arrives 18:30')
  })

  it('strips trailing commas in objects and arrays', () => {
    const input = `{
  "items": [
    {"name": "Ramen", "cost": 15,},
    {"name": "Matcha", "cost": 8,},
  ],
  "currency": "USD",
}`
    expect(safeJsonParse(input)).toEqual({
      items: [
        { name: 'Ramen', cost: 15 },
        { name: 'Matcha', cost: 8 },
      ],
      currency: 'USD',
    })
  })

  it('normalizes undefined and NaN values to null', () => {
    const input = '{"note": undefined, "cost": NaN, "ok": true}'
    expect(safeJsonParse(input)).toEqual({ note: null, cost: null, ok: true })
  })

  it('extracts top-level JSON array containing objects', () => {
    const input = 'Results: [{"day":1},{"day":2}] end.'
    expect(safeJsonParse(input)).toEqual([{ day: 1 }, { day: 2 }])
  })

  it('repairs literal newlines inside JSON string values', () => {
    const input = '{\n  "title": "Day 1\nMorning walk",\n  "days": 1\n}'
    const parsed = safeJsonParse(input)
    expect(parsed.title).toBe('Day 1\nMorning walk')
    expect(parsed.days).toBe(1)
  })

  it('falls back to regex key-value extraction on severely malformed JSON', () => {
    const input = '{ "merchant": "Sushi Bar", "total": 48.5, "verified": true, broken }'
    const parsed = safeJsonParse(input)
    expect(parsed).toEqual({
      merchant: 'Sushi Bar',
      total: 48.5,
      verified: true,
    })
  })

  it('throws on empty input', () => {
    expect(() => safeJsonParse('')).toThrow()
  })

  it('throws on completely non-JSON text with no extractable pairs', () => {
    expect(() => safeJsonParse('Sorry, I cannot read this receipt.')).toThrow()
  })
})
