// The two friends together. The speaker shows the state; the other one moves (flies, or opens and closes like a book).
// The movement goes on while there is work, and stops a few seconds after the answer, so the answer is easy to read.
import { useEffect, useState } from 'react'
import { AbuSamraCharacter } from './AbuSamraCharacter'
import type { AbuSamraState, Speaker } from './states'

const REST_AFTER_MS = 5000

/** turn = a number that changes with every new event, so the movement starts again for each one. */
export function AbuSamraPair({ state, speaker, turn, size }: { state: AbuSamraState; speaker: Speaker; turn: number; size: number }) {
  const working = state === 'thinking' || state === 'reading' || state === 'listening'
  const ended = state === 'answering' || state === 'unknown'
  const [restedTurn, setRestedTurn] = useState(-1)
  useEffect(() => {
    if (!ended) return
    const t = setTimeout(() => setRestedTurn(turn), REST_AFTER_MS)
    return () => clearTimeout(t)
  }, [ended, turn])

  const together = speaker === 'both' || state === 'idle' || state === 'offline'
  const moves = working || (ended && restedTurn !== turn)
  return (
    <div className="ac-pair">
      {(['bird', 'passport'] as const).map((look) => {
        const speaks = together || speaker === look
        return <AbuSamraCharacter key={look} look={look} size={size} state={speaks ? state : 'idle'} moving={!speaks && moves} />
      })}
    </div>
  )
}
