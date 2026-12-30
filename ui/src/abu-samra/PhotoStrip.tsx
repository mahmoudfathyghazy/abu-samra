// Small pictures of the passport photos: in the box before sending, and in the sent message with the progress of each one.
import { useEffect, useState } from 'react'
import { photoStateLabel, type PhotoState } from './photoFiles'

const FIRST = 24 // a folder can hold a hundred photos: draw the first ones, the rest on request
const mark: Record<PhotoState, string> = { waiting: '', reading: '', done: '✓', check: '!', failed: '×', stopped: '–' }

function Photo({ file, state, onRemove }: { file: File; state?: PhotoState; onRemove?: () => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (typeof URL.createObjectURL !== 'function') return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return (
    <li className={`as-photo ${state ? `as-photo-${state}` : ''}`} title={state ? `${file.name}: ${photoStateLabel[state]}` : file.name}>
      {url && <img src={url} alt={file.name} loading="lazy" decoding="async" />}
      {state && mark[state] && <span className="as-photo-mark" aria-label={photoStateLabel[state]}>{mark[state]}</span>}
      {onRemove && <button type="button" onClick={onRemove} aria-label={`شيل ${file.name}`}>×</button>}
    </li>
  )
}

export function PhotoStrip({ files, states, onRemove }: { files: File[]; states?: PhotoState[]; onRemove?: (i: number) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? files : files.slice(0, FIRST)
  const finished = states?.filter((s) => s !== 'waiting' && s !== 'reading').length ?? 0
  return (
    <div className="as-photos-wrap">
      <ul className="as-photos">
        {shown.map((f, i) => <Photo key={`${f.name}-${f.size}-${i}`} file={f} state={states?.[i]} onRemove={onRemove && (() => onRemove(i))} />)}
        {files.length > shown.length && (
          <li><button type="button" className="as-more" onClick={() => setAll(true)}>+{files.length - shown.length}</button></li>
        )}
      </ul>
      {states && finished < files.length && (
        <div className="row small">
          <progress max={files.length} value={finished} aria-label="تقدّم قراية الصور" />
          <span>{finished} من {files.length}</span>
        </div>
      )}
    </div>
  )
}
