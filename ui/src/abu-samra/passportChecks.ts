// AI-01 أبو سمرة: checks on each passport row read by the model, so staff review only the flagged rows.
// Pure functions: tested in test/abuSamra.test.tsx.

export type PassportRow = {
  passport_no: string
  birth_date: string
  sex: string
  expiry_date: string
  last_name: string
  first_name: string
  middle_name: string
}

/** What /ai/passport adds to the fields. Missing = not known. */
export type ScanMeta = {
  file?: string
  mrz_valid?: boolean
  quality_ok?: boolean
  /** The service did not read this photo at all: the row is empty until someone fills it. */
  failed?: boolean
  /** The service looked and did not find a passport in the photo (a book, a ticket, or a page cut off). */
  not_passport?: boolean
  /** A sample passport: its country code is not a real one. Not a check for forged passports. */
  specimen?: boolean
  /** Why the photo is not clear, in the service's words (blurred, dark, glare, cut). */
  quality_note?: string
}

/** look: worth a human eye, but the row is not held back for it. */
export type Issue = { field?: keyof PassportRow; message: string; look?: boolean; specimen?: boolean }
/** The issues that keep a row out of the sheet and the trip until staff decide. */
export const holding = (list: Issue[]) => list.filter((x) => !x.look)

// Umrah 1448 rules, clause 5: the passport must be valid for at least six months
// before the pilgrim's data is entered on the portal.
export const MIN_VALID_MONTHS = 6

/** dd/mm/yyyy -> Date, or null if not a real date. */
export function parseDate(s: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim())
  if (!m) return null
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return date
}

function addMonths(d: Date, n: number): Date {
  const r = new Date(d)
  r.setMonth(r.getMonth() + n)
  return r
}

const NAME = /^[A-Z]+( [A-Z]+)*$/ // Latin capitals, as in the MRZ and the EgyptAir sheet
const PREFIX = new Set(['EL', 'AL']) // EL SAYED: a short word that belongs to the next one
const PASSPORT_NO = /^[A-Z0-9]{6,9}$/ // ICAO 9303: up to 9 letters or digits

/** The least a pilgrim record needs from the passport. Rows without it can be copied but not saved on a trip. */
export function canBeSaved(r: PassportRow): boolean {
  return PASSPORT_NO.test(r.passport_no.trim()) && !!parseDate(r.birth_date) && !!parseDate(r.expiry_date) && (r.sex.trim() === 'M' || r.sex.trim() === 'F') && NAME.test(r.first_name.trim()) && NAME.test(r.last_name.trim())
}

export const NOT_PASSPORT = 'دي مش صفحة جواز. صوّر صفحة البيانات كاملة.'

/** Issues of one row. `allRows` is used for duplicates, `today` for the six-month rule. */
export function checkRow(row: PassportRow, meta: ScanMeta, allRows: PassportRow[], today = new Date()): Issue[] {
  if (meta.failed && !row.passport_no.trim()) return [{ field: 'passport_no', message: 'الصورة دي ماتقرتش: ابعتها تاني، أو اكتب بياناتها في الصف' }]
  if (meta.not_passport && !row.passport_no.trim()) return [{ field: 'passport_no', message: NOT_PASSPORT }]
  const unclear = meta.quality_note || 'الصورة مش واضحة: اتأكد منها أو صوّرها تاني'
  if (meta.quality_ok === false && !row.passport_no.trim() && !row.last_name.trim()) return [{ field: 'passport_no', message: unclear }] // nothing was read: one reason, not seven
  const issues: Issue[] = []

  if (meta.quality_ok === false) issues.push({ message: unclear })
  if (meta.mrz_valid === false) issues.push({ message: 'أرقام التحقق في سطور الـMRZ مش مظبوطة: غالبًا فيه حرف اتقرا غلط' })

  const no = row.passport_no.trim()
  if (!no) issues.push({ field: 'passport_no', message: 'رقم الجواز فاضي' })
  else if (!PASSPORT_NO.test(no)) issues.push({ field: 'passport_no', message: 'رقم الجواز شكله مش مظبوط' })
  else if (allRows.filter((r) => r.passport_no.trim() === no).length > 1)
    issues.push({ field: 'passport_no', message: 'رقم الجواز متكرر في نفس الدفعة' })

  const birth = parseDate(row.birth_date)
  if (!birth) issues.push({ field: 'birth_date', message: 'تاريخ الميلاد لازم يكون dd/mm/yyyy' })
  else if (birth > today) issues.push({ field: 'birth_date', message: 'تاريخ الميلاد في المستقبل' })

  const sex = row.sex.trim()
  if (sex !== 'M' && sex !== 'F') issues.push({ field: 'sex', message: 'النوع لازم يكون M أو F' })

  const expiry = parseDate(row.expiry_date)
  if (!expiry) issues.push({ field: 'expiry_date', message: 'تاريخ الانتهاء لازم يكون dd/mm/yyyy' })
  else if (expiry < today) issues.push({ field: 'expiry_date', message: 'الجواز منتهي' })
  else if (expiry < addMonths(today, MIN_VALID_MONTHS))
    issues.push({ field: 'expiry_date', message: `الجواز صالح أقل من ${MIN_VALID_MONTHS} شهور (ضوابط عمرة 1448، بند 5)` })

  if (!NAME.test(row.last_name.trim())) issues.push({ field: 'last_name', message: 'Last Name فاضي أو فيه حروف مش إنجليزي' })
  if (!NAME.test(row.first_name.trim())) issues.push({ field: 'first_name', message: 'First Name فاضي أو فيه حروف مش إنجليزي' })
  // Middle Name may be empty (one given name only), but if it is there it must be clean.
  const mid = row.middle_name.trim()
  if (mid && !NAME.test(mid)) issues.push({ field: 'middle_name', message: 'Middle Name فيه حروف مش إنجليزي' })

  else if (!mid && issues.length === 0) issues.push({ field: 'middle_name', message: 'اسم أول واحد بس: بص على الجواز، ممكن جزء من الاسم ناقص', look: true })
  for (const f of ['last_name', 'first_name', 'middle_name'] as const)
    if (NAME.test(row[f].trim()) && row[f].trim().split(' ').some((w, k, all) => w.length < 3 && !(PREFIX.has(w) && k < all.length - 1)))
      issues.push({ field: f, message: `${row[f].trim()}: اسم قصير أوي، قارنه بالجواز`, look: true })

  if (meta.specimen) issues.push({ message: 'عينة SPECIMEN، مش جواز حقيقي', look: true, specimen: true })
  return issues
}
