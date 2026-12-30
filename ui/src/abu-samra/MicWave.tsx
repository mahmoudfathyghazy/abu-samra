// The moving wave while the microphone is open. The bars are the real loudness, so a flat line means the microphone hears nothing.
import { useEffect, useRef, useState } from 'react'
import { MAX_SECONDS } from './voice'

const BARS = 48

export function MicWave({ analyser }: { analyser: AnalyserNode }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const c = canvas.current!
    const g = c.getContext('2d')!
    const color = getComputedStyle(c).color
    const wave = new Uint8Array(analyser.fftSize)
    const bars: number[] = Array(BARS).fill(0)
    let frame = 0, last = 0
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw)
      if (t - last < 60) return
      last = t
      analyser.getByteTimeDomainData(wave)
      const loud = Math.sqrt(wave.reduce((s, x) => s + ((x - 128) / 128) ** 2, 0) / wave.length)
      bars.push(Math.min(1, loud * 5))
      bars.shift()
      g.clearRect(0, 0, c.width, c.height)
      g.fillStyle = color
      const w = c.width / BARS
      bars.forEach((v, i) => { const h = Math.max(4, v * c.height); g.fillRect(i * w + w * 0.25, (c.height - h) / 2, w * 0.5, h) })
    }
    frame = requestAnimationFrame(draw)
    const clock = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => { cancelAnimationFrame(frame); clearInterval(clock) }
  }, [analyser])
  return (
    <div className="as-wave">
      <canvas ref={canvas} width={480} height={56} role="img" aria-label="الميكروفون شغال" />
      <span className="code small">0:{String(seconds).padStart(2, '0')} / {Math.floor(MAX_SECONDS / 60)}:00</span>
    </div>
  )
}
