// The road of a batch of passports, in order: read the photo, check the data, copy it to the sheet.
// Every number here is counted from what really happened (the state of each photo, the checks, the copy), never from a timer.
import type { PhotoState } from './photoFiles'

export function PassportFlow({ states, review, copied }: { states: PhotoState[]; /** rows still waiting for a person; undefined while reading */ review?: number; copied?: boolean }) {
  const has = (...s: PhotoState[]) => states.filter((x) => s.includes(x)).length
  const read = has('done', 'check')
  const over = has('waiting', 'reading') === 0
  const lost = has('failed', 'stopped')
  const waiting = review ?? has('check')
  const step = (n: number, title: string, text: string, now: boolean, done: boolean) => (
    <li className={`as-step ${done ? 'as-step-done' : now ? 'as-step-now' : 'as-step-later'}`}>
      <strong>{done ? '✓' : n} {title}</strong>
      <span className="small">{text}</span>
    </li>
  )
  return (
    <ol className="as-steps" aria-label="خطوات الجوازات">
      {step(1, 'قراية الصور', `${read} من ${states.length} اتقرت${lost ? `، ${lost} لأ` : ''}`, !over, over && read > 0)}
      {step(2, 'فحص البيانات', read === 0 ? 'لسه' : `${read} اتفحصت، ${waiting} محتاجة مراجعة`, read > 0, over && read > 0 && waiting === 0)}
      {step(3, 'الشيت', copied ? 'اتنسخ' : over && read > 0 ? 'مستني تنسخه' : 'لسه', over && read > 0, !!copied)}
    </ol>
  )
}
