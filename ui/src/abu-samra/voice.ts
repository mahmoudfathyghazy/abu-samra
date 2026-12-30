// Voice for Abu Samra: records from the microphone and gives back a 16 kHz mono WAV.
// Browsers record webm, which /ai/stt does not take (wav, mp3, m4a, ogg), so the sound is turned into WAV here.

/** Stops by itself after this many seconds (a 60 s WAV is about 2 MB; the limit is 10 MB). */
export const MAX_SECONDS = 60
const RATE = 16000

export type Recording = { /** The live sound, for the moving wave. */ analyser: AnalyserNode; stop: () => void; cancel: () => void; done: Promise<File | null> }

/** Samples (-1..1) -> a WAV file, 16 bit mono. */
export function toWav(samples: Float32Array, rate = RATE): Blob {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  text(36, 'data'); v.setUint32(40, samples.length * 2, true)
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true))
  return new Blob([v.buffer as ArrayBuffer], { type: 'audio/wav' })
}

/** Opens the microphone (the browser asks the first time). `done` gives the file, or null when cancelled or under half a second. */
export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new DOMException('no microphone here', 'NotSupportedError')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const rec = new MediaRecorder(stream)
  const live = new AudioContext()
  const analyser = live.createAnalyser()
  analyser.fftSize = 512
  live.createMediaStreamSource(stream).connect(analyser)
  const parts: Blob[] = []
  let cancelled = false
  const stop = () => { if (rec.state !== 'inactive') rec.stop() }
  const timer = setTimeout(stop, MAX_SECONDS * 1000)
  const done = new Promise<File | null>((resolve, reject) => {
    rec.ondataavailable = (e) => parts.push(e.data)
    rec.onstop = async () => {
      clearTimeout(timer)
      void live.close()
      stream.getTracks().forEach((t) => t.stop()) // the red dot in the browser goes off
      if (cancelled) return resolve(null)
      const ctx = new AudioContext({ sampleRate: RATE })
      try {
        const sound = await ctx.decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer())
        resolve(sound.duration < 0.5 ? null : new File([toWav(sound.getChannelData(0))], 'voice.wav', { type: 'audio/wav' }))
      } catch (e) {
        reject(e)
      } finally {
        void ctx.close()
      }
    }
  })
  rec.start()
  return { analyser, stop, cancel: () => { cancelled = true; stop() }, done }
}

export function micError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError') return 'المتصفح مانع الميكروفون. دوس على علامة القفل جنب العنوان واسمح بالميكروفون، وجرّب تاني.'
  if (name === 'NotFoundError') return 'مفيش ميكروفون متوصّل بالجهاز.'
  if (name === 'NotSupportedError') return 'التسجيل بيشتغل على localhost أو https بس. افتح الموقع من localhost.'
  if (name === 'NotReadableError') return 'الميكروفون مشغول في برنامج تاني. اقفله وجرّب تاني.'
  return 'التسجيل ماكملش. جرّب تاني، أو ارفع ملف صوت من زرار +.'
}
