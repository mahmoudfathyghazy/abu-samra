import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import type { AiPassportResult } from '../api/ai'
import { aiErrorMessage, mapLimit, toMeta, toRow, toSheetDate } from '../abu-samra/aiMapping'
import { checkRow, NOT_PASSPORT } from '../abu-samra/passportChecks'

// SYNTHETIC: the ICAO 9303 specimen passport, not a real person.
const specimen: AiPassportResult = {
  is_passport: true,
  quality_ok: true,
  fields: { surname: 'ERIKSSON', given_names: 'ANNA MARIA', passport_no: 'L898902C3', nationality: 'UTO', birth_date: '1974-08-12', sex: 'F', expiry_date: '2032-04-15' },
  mrz_valid: true,
}

describe('toSheetDate', () => {
  it('turns ISO into dd/mm/yyyy, keeps dd/mm/yyyy, empties the rest', () => {
    expect(toSheetDate('1974-08-12')).toBe('12/08/1974')
    expect(toSheetDate('12/08/1974')).toBe('12/08/1974')
    expect(toSheetDate(null)).toBe('')
    expect(toSheetDate('740812')).toBe('')
  })
})

describe('toRow / toMeta', () => {
  it('follows the name rule and gives a clean row for a good scan', () => {
    const row = toRow(specimen)
    expect(row).toEqual({ passport_no: 'L898902C3', birth_date: '12/08/1974', sex: 'F', expiry_date: '15/04/2032', last_name: 'ERIKSSON', first_name: 'ANNA', middle_name: 'MARIA' })
    expect(checkRow(row, toMeta(specimen, 'a.jpg'), [row], new Date(2027, 0, 1))).toEqual([])
  })

  it('flags a photo that is not a passport and a bad MRZ', () => {
    const bad: AiPassportResult = { ...specimen, is_passport: false, mrz_valid: false, fields: {} }
    const meta = toMeta(bad, 'b.jpg')
    expect(meta).toEqual({ file: 'b.jpg', mrz_valid: false, quality_ok: false, not_passport: true })
    expect(checkRow(toRow(bad), meta, [toRow(bad)]).map((x) => x.message)).toEqual([NOT_PASSPORT]) // one clear line, not seven
  })
})

describe('aiErrorMessage', () => {
  it('gives an Arabic message per code', () => {
    expect(aiErrorMessage(new ApiError(401, 'unauthorized', 'x'))).toContain('AI_KEY')
    expect(aiErrorMessage(new ApiError(503, 'not_ready', 'لسه مش جاهزة'))).toBe('لسه مش جاهزة')
    expect(aiErrorMessage(new ApiError(500, null, 'x'))).toContain('AI_API_URL') // the proxy could not reach the service
    expect(aiErrorMessage(new Error('x'))).toContain('أبو سمرة')
  })
})

describe('mapLimit', () => {
  it('keeps the order, runs at most N at once, and one failure does not stop the rest', async () => {
    let running = 0
    let peak = 0
    const res = await mapLimit([1, 2, 3, 4, 5], 2, async (x) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      if (x === 3) throw new Error('bad photo')
      return x * 10
    })
    expect(peak).toBeLessThanOrEqual(2)
    expect(res.map((r) => (r.status === 'fulfilled' ? r.value : 'x'))).toEqual([10, 20, 'x', 40, 50])
  })
})
