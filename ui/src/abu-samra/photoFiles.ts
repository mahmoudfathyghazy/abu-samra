// Which picked files Abu Samra can read. Looks at the bytes, not only the name: a jfif, webp or JPG from a scanner app is a photo too.
// The service takes jpg and png up to 8 MB , so other kinds and bigger photos are turned into JPEG here in the browser.
export const MAX_PHOTO_MB = 8
export const MAX_PHOTOS = 50
const MAX_SIDE = 3000

/** What happened to one photo: waiting for its turn, being read now, clean, needs review, not read, stopped by the person. */
export type PhotoState = 'waiting' | 'reading' | 'done' | 'check' | 'failed' | 'stopped'
export const photoStateLabel: Record<PhotoState, string> = {
  waiting: 'مستنية دورها', reading: 'بتتقري دلوقتي', done: 'اتقرت', check: 'اتقرت ومحتاجة مراجعة', failed: 'ماتقرتش', stopped: 'ماتقرتش: اتوقفت',
}

export type Kind = 'jpeg' | 'png' | 'other-image' | 'pdf' | 'heic' | 'unknown'
export function kindOf(b: Uint8Array): Kind {
  const text = String.fromCharCode(...b.slice(0, 16))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (text.startsWith('\x89PNG')) return 'png'
  if (text.startsWith('%PDF')) return 'pdf'
  if (text.slice(4, 8) === 'ftyp') return /avif/.test(text) ? 'other-image' : 'heic'
  if ((text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') || text.startsWith('GIF8') || text.startsWith('BM')) return 'other-image'
  return 'unknown'
}

function firstBytes(f: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer))
    r.onerror = () => reject(r.error)
    r.readAsArrayBuffer(f.slice(0, 16))
  })
}

async function toJpeg(f: File, name: string): Promise<File> {
  const bmp = await createImageBitmap(f)
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff' // a transparent picture gets paper behind it
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))
  if (!blob) throw new Error('not converted')
  return new File([blob], name, { type: 'image/jpeg' })
}

export async function pickPhotos(list: File[], fromFolder: boolean, room = MAX_PHOTOS): Promise<{ photos: File[]; note: string }> {
  const photos: File[] = []
  const bad: string[] = []
  let pdf = 0, heic = 0, extra = 0
  for (const f of list) {
    const kind = await firstBytes(f).then(kindOf, () => 'unknown' as Kind)
    if (kind === 'pdf') { pdf++; continue }
    if (kind === 'heic') { heic++; continue }
    if (kind === 'unknown') { bad.push(f.name); continue }
    if (photos.length >= room) { extra++; continue }
    const base = f.name.replace(/\.[^.]*$/, '') || 'photo'
    try {
      if (kind === 'other-image' || f.size > MAX_PHOTO_MB * 1024 * 1024) photos.push(await toJpeg(f, base + '.jpg'))
      else if (kind === 'jpeg') photos.push(/\.jpe?g$/i.test(f.name) && f.type === 'image/jpeg' ? f : new File([f], base + '.jpg', { type: 'image/jpeg' }))
      else photos.push(/\.png$/i.test(f.name) && f.type === 'image/png' ? f : new File([f], base + '.png', { type: 'image/png' }))
    } catch {
      bad.push(f.name)
    }
  }
  if (fromFolder && !photos.length && !pdf && !heic) return { photos, note: 'الفولدر ده مفيهوش صور.' }
  const notes: string[] = []
  if (extra && !photos.length) notes.push(`معاك ${MAX_PHOTOS} صورة خلاص. خلّيه يقراهم الأول، وبعدين ارفع الباقي.`)
  else if (extra) notes.push(`هقرا أول ${photos.length} صورة. فاضل ${extra}، ارفعهم بعد كده.`)
  if (pdf) notes.push(`${pdf} ملف PDF مايتقراش: من CamScanner اختار حفظ كصور JPG.`)
  if (heic) notes.push(`${heic} صورة HEIC من آيفون ماتتقراش: احفظها JPG الأول.`)
  if (bad.length && !fromFolder) notes.push(`سبت ${bad.length} ملف مش صورة (${bad[0]}).`) // in a folder a list or a csv is expected: nothing to say
  return { photos, note: notes.join(' ') }
}
