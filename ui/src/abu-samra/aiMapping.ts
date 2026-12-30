// AI-01: turns the AI service answers into what the Abu Samra page shows. Pure functions, tested in test/aiMapping.test.ts.
import { ApiError } from '../api/client'
import type { AiHealth, AiPassportResult } from '../api/ai'
import type { PassportRow, ScanMeta } from './passportChecks'

/** yyyy-mm-dd -> dd/mm/yyyy (the EgyptAir sheet format). dd/mm/yyyy stays. Anything else -> '' so the row is flagged. */
export function toSheetDate(s: string | null | undefined): string {
  const v = (s ?? '').trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`
  return /^\d{2}\/\d{2}\/\d{4}$/.test(v) ? v : ''
}

/** Name rule: first given name = First Name, the rest = Middle Name, MRZ surname = Last Name. */
export function toRow(r: AiPassportResult): PassportRow {
  const f = r.fields ?? {}
  const given = (f.given_names ?? '').trim().toUpperCase().split(/\s+/).filter(Boolean)
  return {
    passport_no: (f.passport_no ?? '').trim().toUpperCase(),
    birth_date: toSheetDate(f.birth_date),
    sex: (f.sex ?? '').trim().toUpperCase(),
    expiry_date: toSheetDate(f.expiry_date),
    last_name: (f.surname ?? '').trim().toUpperCase(),
    first_name: given[0] ?? '',
    middle_name: given.slice(1).join(' '),
  }
}

export function toMeta(r: AiPassportResult, file: string): ScanMeta {
  return { file, ...(r.specimen ? { specimen: true } : {}), mrz_valid: r.mrz_valid, quality_ok: r.quality_ok && r.is_passport, not_passport: !r.is_passport, ...(r.is_passport && !r.quality_ok && r.quality_issues?.[0] ? { quality_note: r.quality_issues[0] } : {}) }
}

/** An empty row for a photo the service could not read at all, so it still shows (flagged) in the table. */
export function failedRow(): PassportRow {
  return { passport_no: '', birth_date: '', sex: '', expiry_date: '', last_name: '', first_name: '', middle_name: '' }
}

/** The line at the top of the page: connected, or what is missing. null = the service did not answer. */
export function healthNote(h: AiHealth | null): string {
  if (!h) return 'خدمة الـ AI مش بترد'
  if (h.chat === false) return 'الخدمة شغالة، بس الشات محتاج HF_TOKEN والفهرس'
  return 'أبو سمرة متصل'
}

/** Arabic message for an error of the AI service (codes from service/app/main.py). */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'unauthorized':
        return 'المفتاح مش مظبوط: AI_KEY في ui/.env.local لازم يبقى نفس GHAZY_AI_KEY في الخدمة.'
      case 'too_large':
        return 'الملف أكبر من المسموح.'
      case 'not_ready':
      case 'unsupported_type':
      case 'empty_file':
        return e.message
    }
    if (isOffline(e)) return 'مش واصل لخدمة الـ AI. اتأكد إنها شغالة وإن AI_API_URL صح في ui/.env.local.'
  }
  return 'حصل خطأ في أبو سمرة. جرّب تاني.'
}

/** True when the call never got to the service (address, key or network), so the badge must not say connected. */
export function isOffline(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true
  return e.status === 0 || e.status === 401 || (e.status >= 500 && e.code === null) // no code = the proxy answered, not the service
}

/** The speech model sometimes repeats one word for ever: "x x x x" -> "x". */
export function cleanSpeech(s: string): string {
  return s.replace(/(\S+)(?:\s+\1){3,}(?:\s+\S+$)?/g, '$1').trim()
}

/** Runs `work` on every item, at most `limit` at a time, keeping the order. One failure does not stop the rest. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (x: T, i: number) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  async function lane() {
    while (next < items.length) {
      const i = next++
      try {
        out[i] = { status: 'fulfilled', value: await work(items[i], i) }
      } catch (reason) {
        out[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
  return out
}
