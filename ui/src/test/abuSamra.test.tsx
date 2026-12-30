import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AbuSamraPage } from '../abu-samra/AbuSamraPage'
import { aiApi, type AiPassportResult } from '../api/ai'
import { toWav } from '../abu-samra/voice'

// The API is replaced with SYNTHETIC rows (never real passports): 5 planted problems + photo 41 repeats the number of photo 1.
function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function fakeResult(i: number): AiPassportResult {
  const soon = new Date()
  soon.setMonth(soon.getMonth() + 2)
  const r: AiPassportResult = {
    is_passport: true,
    quality_ok: true,
    mrz_valid: true,
    fields: {
      passport_no: `A${String(10000001 + i)}`,
      birth_date: `19${60 + (i % 35)}-0${(i % 9) + 1}-${String((i % 27) + 1).padStart(2, '0')}`,
      sex: i % 2 ? 'F' : 'M',
      expiry_date: '2030-01-01',
      surname: 'SAMPLE',
      given_names: `PILGRIM${String.fromCharCode(65 + (i % 26))} TEST DEMO`,
    },
  }
  if (i === 3) { r.mrz_valid = false; r.fields.passport_no = r.fields.passport_no!.replace('0', 'O') }
  if (i === 9) r.fields.expiry_date = iso(soon) // valid less than 6 months
  if (i === 17) { r.quality_ok = false; r.fields.given_names = '' } // blurry photo
  if (i === 28) r.fields.expiry_date = '2025-03-15' // expired
  if (i === 40) r.fields.passport_no = `A${String(10000001)}` // same number as photo 1
  return r
}
vi.mock('../api/ai', () => ({
  aiApi: {
    health: vi.fn(async () => ({ status: 'ok', chat: true, passports: true, voice: true })),
    chat: vi.fn(async () => ({ answer: 'حسب كتاب ضوابط العمرة 1448، البند 3.', confidence: 'high' })),
    passport: vi.fn(async (f: File) => fakeResult(Number(/p(\d+)\./.exec(f.name)![1]))),
    stt: vi.fn(async () => ({ text: '' })),
  },
}))

function renderPage() {
  return render(<AbuSamraPage />)
}
import { checkRow, holding, parseDate, type PassportRow } from '../abu-samra/passportChecks'

const ok: PassportRow = {
  passport_no: 'A12345678',
  birth_date: '05/06/1960',
  sex: 'M',
  expiry_date: '01/01/2030',
  last_name: 'SAMPLE',
  first_name: 'PILGRIM',
  middle_name: 'TEST DEMO',
}
const today = new Date(2026, 11, 13)
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) // the page looks at the first bytes
const attached = () => screen.findByText(/صورة جاهزة/)

describe('passport checks', () => {
  it('a clean row has no issues', () => {
    expect(checkRow(ok, { mrz_valid: true, quality_ok: true }, [ok], today)).toEqual([])
  })
  it('six-month rule, expired, bad date', () => {
    expect(checkRow({ ...ok, expiry_date: '01/03/2027' }, {}, [], today)[0].message).toMatch(/أقل من 6/)
    expect(checkRow({ ...ok, expiry_date: '01/01/2026' }, {}, [], today)[0].message).toBe('الجواز منتهي')
    expect(parseDate('31/02/2020')).toBeNull()
  })
  it('duplicates, MRZ, quality, gender, names', () => {
    const iss = checkRow({ ...ok, sex: 'X', first_name: 'محمد' }, { mrz_valid: false, quality_ok: false }, [ok, ok], today)
    const fields = iss.map((x) => x.field)
    expect(fields).toContain('passport_no')
    expect(fields).toContain('sex')
    expect(fields).toContain('first_name')
    expect(iss.length).toBe(5)
  })
  it('a missing or very short name part asks for a look, and a sample country code is said, but the row is not held back', () => {
    const only = (o: Partial<PassportRow>, meta = {}) => checkRow({ ...ok, ...o }, meta, [], today)
    expect(only({ middle_name: '' })).toMatchObject([{ field: 'middle_name', look: true }])
    expect(only({ last_name: 'AB' })).toMatchObject([{ field: 'last_name', look: true }])
    expect(only({ last_name: 'EL SAYED' })).toEqual([])
    expect(only({}, { specimen: true })[0].message).toMatch(/SPECIMEN/)
    expect(holding(only({ middle_name: '' }, { specimen: true }))).toEqual([])
  })
})

describe('أبو سمرة (fake API)', () => {
  it('shows the greeting, then the answer after send', async () => {
    renderPage()
    expect(screen.getByText('أبو سمرة')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('اكتب لأبو سمرة...'), { target: { value: 'إيه شروط سن المعتمر؟' } })
    fireEvent.click(screen.getByLabelText('إرسال'))
    expect(await screen.findByText(/كتاب ضوابط العمرة/)).toBeTruthy()
  })

  it('the character follows the real work: listening, thinking, answering, unknown, offline, reading', async () => {
    const { container } = renderPage()
    const shows = (s: string) => waitFor(() => expect(container.querySelector(`.ac-${s}`)).toBeTruthy())
    const ask = (q: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: q } })
      fireEvent.click(screen.getByLabelText('إرسال'))
    }
    await shows('idle')

    let heard!: (r: { text: string }) => void
    vi.mocked(aiApi.stt).mockReturnValueOnce(new Promise((r) => { heard = r }))
    fireEvent.change(container.querySelector('input[accept*=".wav"]')!, { target: { files: [new File(['x'], 'a.wav', { type: 'audio/wav' })] } })
    await shows('listening')
    heard({ text: 'سؤال' })
    await shows('idle')

    let reply!: (r: { answer: string; confidence: 'high' }) => void
    vi.mocked(aiApi.chat).mockReturnValueOnce(new Promise((r) => { reply = r }))
    ask('س1')
    await shows('thinking')
    expect(container.querySelector('.as-who .ac-bird.ac-thinking')).toBeTruthy()
    expect(container.querySelector('.as-who .ac-passport.ac-moving')).toBeTruthy() // the other one moves
    reply({ answer: 'رد', confidence: 'high' })
    await shows('answering')

    vi.mocked(aiApi.chat).mockResolvedValueOnce({ answer: 'معنديش', confidence: 'none', tool_calls: [{ name: 'search_rules', ok: false }] })
    ask('س2')
    await shows('unknown')
    expect(screen.getByText('مفيش إجابة مؤكدة')).toBeTruthy()

    vi.mocked(aiApi.chat).mockRejectedValueOnce(new Error('down'))
    ask('س3')
    await shows('offline')

    let read!: (r: AiPassportResult) => void
    vi.mocked(aiApi.passport).mockReturnValueOnce(new Promise((r) => { read = r }))
    fireEvent.change(container.querySelector('input[type=file][multiple]')!, { target: { files: [new File([JPG], 'p0.jpg', { type: 'image/jpeg' })] } })
    await attached()
    fireEvent.click(screen.getByLabelText('إرسال'))
    await shows('reading')
    expect(container.querySelector('.as-who .ac-passport.ac-reading')).toBeTruthy()
    expect(container.querySelector('.as-who .ac-bird.ac-moving')).toBeTruthy()
    read(fakeResult(0))
    await shows('answering')
  })

  it('a photo that is not a passport is said plainly, with no table', async () => {
    const { container } = renderPage()
    vi.mocked(aiApi.passport).mockResolvedValueOnce({ is_passport: false, quality_ok: false, mrz_valid: false, fields: {} })
    fireEvent.change(container.querySelector('input[type=file][multiple]')!, { target: { files: [new File([JPG], 'p0.jpg', { type: 'image/jpeg' })] } })
    await attached()
    fireEvent.click(screen.getByLabelText('إرسال'))
    expect(await screen.findByText(/دي مش صفحة جواز/)).toBeTruthy()
    expect(container.querySelector('.as-table')).toBeNull()
  })

  it('refresh shows that it checked; the microphone button never opens a file picker', async () => {
    const { container } = renderPage()
    expect(await screen.findByText(/اتفحص/)).toBeTruthy()
    const before = vi.mocked(aiApi.health).mock.calls.length
    fireEvent.click(screen.getByText('تحديث'))
    expect(screen.getByText(/بشوف الاتصال/)).toBeTruthy()
    expect(await screen.findByText(/اتفحص/)).toBeTruthy()
    expect(vi.mocked(aiApi.health).mock.calls.length).toBe(before + 1)

    const picker = vi.spyOn(container.querySelector<HTMLInputElement>('input[accept*=".wav"]')!, 'click')
    fireEvent.click(screen.getByLabelText('سجّل صوتك')) // no microphone in this test browser: it says so
    expect(await screen.findByText(/localhost أو https/)).toBeTruthy()
    expect(picker).not.toHaveBeenCalled()
  })

  it('a recording becomes a 16 kHz mono WAV', async () => {
    const b = toWav(new Float32Array(16000))
    expect(b.type).toBe('audio/wav')
    expect(b.size).toBe(44 + 32000)
  })

  it('50 images: summary, only flagged rows first, row edit fixes a flag', async () => {
    const { container } = renderPage()
    const input = container.querySelector('input[type=file][multiple]') as HTMLInputElement
    const imgs = Array.from({ length: 50 }, (_, k) => new File([JPG], `p${k}.jpg`, { type: 'image/jpeg' }))
    fireEvent.change(input, { target: { files: imgs } })
    await attached()
    fireEvent.click(screen.getByLabelText('إرسال'))
    await waitFor(() => expect(container.querySelectorAll('.as-row-bad').length).toBeGreaterThan(0))

    const heads = Array.from(container.querySelectorAll('.as-table th')).map((t) => t.textContent).slice(1, 8)
    expect(heads).toEqual(['Passport Number', 'Date of birth', 'Gender', 'Date of expired', 'Last Name', 'First Name', 'Middle Name'])

    const bad = container.querySelectorAll('.as-row-bad').length
    expect(bad).toBe(6) // 5 planted + photo 1 (its number is repeated in photo 41)
    expect(container.querySelectorAll('.as-row-ok, .as-row-bad').length).toBe(50) // every row at first: names need a human eye
    fireEvent.click(screen.getByText(/اللي فيه مشاكل/))
    expect(container.querySelectorAll('.as-row-ok').length).toBe(0)
    fireEvent.click(screen.getByText(/اعرض الكل/))

    // Photo 18 (index 17): blurry and empty First Name. Filling the name removes that flag only.
    const row18 = container.querySelectorAll('.as-row-ok, .as-row-bad')[17]
    expect(row18.className).toBe('as-row-bad')
    const inputs = row18.querySelectorAll('input')
    fireEvent.change(inputs[5], { target: { value: 'PILGRIMR' } })
    const row18again = container.querySelectorAll('.as-row-ok, .as-row-bad')[17]
    expect(row18again.className).toBe('as-row-bad') // still bad: the photo is blurry (quality)
    expect(row18again.nextElementSibling?.textContent).not.toMatch(/First Name/)
    expect(container.querySelectorAll('.as-row-bad').length).toBe(bad)

    // Keep a flagged row anyway: it leaves "needs review", the warning stays.
    const why = container.querySelectorAll('.as-why')[0]
    fireEvent.click(why.querySelector('button')!)
    expect(container.querySelectorAll('.as-row-bad').length).toBe(bad - 1)
    expect(container.querySelectorAll('.as-row-kept').length).toBe(1)
    expect(container.querySelector('.as-why-kept')?.textContent).toMatch(/اتسجل رغم التنبيه/)
    expect(screen.getByText(/1 اتسجل رغم التنبيه/)).toBeTruthy()
  })
})
