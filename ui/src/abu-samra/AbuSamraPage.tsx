// Abu Samra: chat, passport photos and voice in one page. Every call goes through /api (vite.config.ts), so the page never sees the key.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { aiApi, type AiChatAnswer, type AiChatTurn, type AiHealth } from '../api/ai'
import { aiErrorMessage, cleanSpeech, failedRow, isOffline, healthNote, mapLimit, toMeta, toRow } from './aiMapping'
import { AiSteps } from './AiSteps'
import { answerSpeaker, answerState, handOver } from './answerSteps'
import { PassportFlow } from './PassportFlow'
import { toTsv } from './sheet'
import { MicWave } from './MicWave'
import { MAX_PHOTOS, pickPhotos, type PhotoState } from './photoFiles'
import { PhotoStrip } from './PhotoStrip'
import { AbuSamraCharacter } from './character/AbuSamraCharacter'
import { AbuSamraPair } from './character/AbuSamraPair'
import { stateLabel, type AbuSamraState, type Speaker } from './character/states'
import './abuSamra.css'
import { micError, startRecording, type Recording } from './voice'
import { checkRow, holding, NOT_PASSPORT, type Issue, type PassportRow, type ScanMeta } from './passportChecks'

type Msg =
  | { role: 'user'; text: string; photos?: File[]; states?: PhotoState[] }
  | { role: 'bot'; text: string; rows?: PassportRow[]; metas?: ScanMeta[]; ai?: { answer: AiChatAnswer; seconds: number }; who?: Speaker; copied?: boolean }

// Column order of the copy = columns A..G of the airline name sheet: paste at column A.
// The model gives given_names in one field: first word = First Name, the rest = Middle Name.
const columns: { key: keyof PassportRow; label: string }[] = [
  { key: 'passport_no', label: 'Passport Number' },
  { key: 'birth_date', label: 'Date of birth' },
  { key: 'sex', label: 'Gender' },
  { key: 'expiry_date', label: 'Date of expired' },
  { key: 'last_name', label: 'Last Name' },
  { key: 'first_name', label: 'First Name' },
  { key: 'middle_name', label: 'Middle Name' },
]


export function AbuSamraPage() {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [fileNote, setFileNote] = useState('')
  const [dragging, setDragging] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  async function addFiles(list: FileList | File[] | null, fromFolder = false) {
    let all = Array.from(list ?? [])
    const audio = fromFolder ? undefined : all.find((f) => /\.(wav|mp3|m4a|ogg)$/i.test(f.name))
    if (audio) {
      void sendAudio(audio)
      all = all.filter((f) => f !== audio)
    }
    if (!all.length) return
    setFileNote('بجهّز الصور...')
    const r = await pickPhotos(all, fromFolder, MAX_PHOTOS - files.length)
    setFiles((fs) => [...fs, ...r.photos])
    setFileNote(r.note)
    box.current?.focus() // so Enter sends right after picking
  }
  // 'on' = the microphone is open, 'writing' = the service is turning the sound into text
  const [mic, setMic] = useState<'off' | 'on' | 'writing'>('off')
  const recording = mic !== 'off'
  const rec = useRef<Recording | null>(null)
  useEffect(() => () => rec.current?.cancel(), [])
  const [copied, setCopied] = useState<number | null>(null)
  // Answers where only the flagged rows are shown
  const [onlyIssues, setOnlyIssues] = useState<Map<number, number[]>>(new Map())
  const [addMenu, setAddMenu] = useState(false)
  // Flagged rows the staff chose to keep anyway ("سجّله برضه"), as "answer-row". The warning stays on the row.
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  function toggleAccept(key: string) {
    setAccepted((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  }
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef<AbortController | null>(null) // the stop button cuts what is running
  const [health, setHealth] = useState<AiHealth | null>(null) // null = no answer
  const [checking, setChecking] = useState(true)
  const [checkedAt, setCheckedAt] = useState('')
  // What the character shows: the running job first, then how the last one ended, then the connection.
  const [job, setJob] = useState<'thinking' | 'reading' | null>(null)
  const [last, setLast] = useState<AbuSamraState | null>(null)
  const [lastWho, setLastWho] = useState<Speaker>('bird')
  const [turn, setTurn] = useState(0)
  const state: AbuSamraState = recording ? 'listening' : (job ?? last ?? (!health && !checking ? 'offline' : 'idle'))
  // The bird takes the question, the passport takes the photos; the answer itself decides who speaks at the end.
  const speaker: Speaker = recording || job === 'thinking' ? 'bird' : job === 'reading' ? 'passport' : lastWho

  async function checkHealth(quiet = false) {
    if (!quiet) setChecking(true)
    let h: AiHealth | null = null
    try {
      h = await aiApi.health()
      setLast((s) => (s === 'offline' ? null : s))
    } catch {
      // stays null: no answer
    }
    setHealth(h)
    setChecking(false)
    setCheckedAt(new Date().toLocaleTimeString('en-GB'))
  }
  useEffect(() => {
    void checkHealth()
  }, [])
  // Looks again by itself every half minute while the page is on the screen
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden && !running.current) void checkHealth(true) }, 30000)
    return () => clearInterval(t)
  }, [])
  // The badge follows the last real call: a lost call shows as not connected, then it looks again by itself.
  const again = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(again.current), [])
  function lostCall(e: unknown): AbuSamraState {
    if (!isOffline(e)) return 'idle'
    setHealth(null)
    clearTimeout(again.current)
    again.current = setTimeout(() => void checkHealth(), 6000)
    return 'offline'
  }
  // The chat stays at its end: always after sending, and when the answer comes unless the person scrolled up to read.
  const end = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  useEffect(() => {
    const onScroll = () => { if (end.current) atEnd.current = end.current.getBoundingClientRect().top < window.innerHeight + 120 }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [])
  useLayoutEffect(() => {
    if (msgs.length && atEnd.current) end.current?.scrollIntoView?.({ block: 'end' })
  }, [msgs.length, turn])

  const folderInput = useRef<HTMLInputElement>(null)

  async function send() {
    const q = text.trim()
    if (busy || (!q && files.length === 0)) return
    const images = files
    atEnd.current = true
    const userMsg: Msg = { role: 'user', text: q, ...(images.length ? { photos: images, states: images.map(() => 'waiting' as PhotoState) } : {}) }
    const mark = (k: number, s: PhotoState) =>
      setMsgs((m) => m.map((x, n) => (n === at - 1 && x.role === 'user' && x.states ? { ...x, states: x.states.map((o, j) => (j === k ? s : o)) } : x)))
    const history: AiChatTurn[] = msgs
      .filter((m) => m.text && !(m.role === 'bot' && m.rows))
      .slice(-6)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }))
    const at = msgs.length + 1 // index of the bot answer
    setMsgs((m) => [...m, userMsg, { role: 'bot', text: images.length ? `بقرا ${images.length} صورة...` : 'بفكر...' }])
    setText('')
    setFiles([])
    setFileNote('')
    setBusy(true)
    setJob(images.length ? 'reading' : 'thinking')
    let bot: Msg
    let ended: AbuSamraState = 'answering'
    let who: Speaker = images.length ? 'passport' : 'bird'
    const t0 = performance.now()
    const ctrl = new AbortController()
    running.current = ctrl
    try {
      if (images.length) {
        const all = await mapLimit(images, 2, async (f, k) => {
          if (ctrl.signal.aborted) { mark(k, 'stopped'); throw new Error('stopped') }
          mark(k, 'reading')
          try {
            const r = await aiApi.passport(f, ctrl.signal)
            mark(k, !r.is_passport || holding(checkRow(toRow(r), toMeta(r, f.name), [])).length ? 'check' : 'done')
            return r
          } catch (e) {
            mark(k, ctrl.signal.aborted ? 'stopped' : 'failed')
            throw e
          }
        })
        // Stopped half way: what was read stays, the rest is left out
        const stopped = ctrl.signal.aborted
        const read0 = all.map((r, k) => ({ r, f: images[k] })).filter((x) => !stopped || x.r.status === 'fulfilled')
        const res = read0.map((x) => x.r)
        const used = read0.map((x) => x.f)
        const failed = res.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
        if (stopped && !res.length) {
          bot = { role: 'bot', text: 'وقفت قبل ما أقرا أي صورة.' }
          ended = 'idle'
        } else if (failed.length === used.length) {
          bot = { role: 'bot', text: aiErrorMessage(failed[0].reason) }
          ended = lostCall(failed[0].reason)
        } else {
          const rows = res.map((r) => (r.status === 'fulfilled' ? toRow(r.value) : failedRow()))
          const metas: ScanMeta[] = res.map((r, k) =>
            r.status === 'fulfilled' ? toMeta(r.value, used[k].name) : { file: used[k].name, failed: true },
          )
          const flagged = rows.filter((r, k) => holding(checkRow(r, metas[k], rows)).length > 0).length
          const others = metas.filter((m, k) => m.not_passport && !rows[k].passport_no).length
          const read = rows.filter((r) => r.passport_no).length // a blurred photo gave nothing: it is not counted as read
          let t =
            (stopped ? `وقفت بعد ${used.length} من ${images.length}. ` : '') +
            `قريت ${read} جواز: ${used.length - flagged} سليم` +
            (flagged ? `، و${flagged} محتاجين مراجعة (باللون الأصفر). صلّحهم في الجدول نفسه.` : '.')
          if (failed.length) t += ` (${failed.length} صورة ماتقرتش: ${aiErrorMessage(failed[0].reason)})`
          if (others) t += ` (${others} صورة مش باين فيها جواز)`
          // Nothing that looks like a passport: say so, with no empty table
          bot = others === used.length ? { role: 'bot', text: NOT_PASSPORT } : { role: 'bot', text: t, rows, metas }
        }
      } else {
        const answer = await aiApi.chat(q, history, ctrl.signal)
        bot = { role: 'bot', text: answer.answer, ai: { answer, seconds: (performance.now() - t0) / 1000 } }
        ended = answerState(answer)
        who = answerSpeaker(answer)
      }
    } catch (e) {
      bot = { role: 'bot', text: ctrl.signal.aborted ? 'وقفت.' : aiErrorMessage(e) }
      ended = ctrl.signal.aborted ? 'idle' : lostCall(e)
    }
    running.current = null
    setMsgs((m) => m.map((x, k) => (k === at ? { ...bot, who } : x)))
    setBusy(false)
    setJob(null)
    setLast(ended)
    setLastWho(who)
    setTurn((n) => n + 1)
  }

  function editCell(msgIndex: number, rowIndex: number, key: keyof PassportRow, value: string) {
    setMsgs((m) =>
      m.map((msg, i) => {
        if (i !== msgIndex || msg.role !== 'bot' || !msg.rows) return msg
        const rows = msg.rows.map((r, j) => (j === rowIndex ? { ...r, [key]: key.endsWith('_date') ? value : value.toUpperCase() } : r))
        return { ...msg, rows }
      }),
    )
  }

  const sheetDone = (i: number) => setMsgs((m) => m.map((x, k) => (k === i && x.role === 'bot' ? { ...x, copied: true } : x)))

  async function copyRows(msgIndex: number, rows: PassportRow[], flagged: number) {
    if (flagged && !window.confirm(`لسه فيه ${flagged} صف فيهم مشاكل. تنسخ برضه؟`)) return
    // Tab-separated, no header: pastes straight into Excel cells.
    await navigator.clipboard.writeText(toTsv(rows))
    setCopied(msgIndex)
    sheetDone(msgIndex)
    setTimeout(() => setCopied(null), 5000)
  }

  /** First press opens the microphone, the second stops it; the words come into the box to read before sending. */
  async function toggleMic() {
    if (mic === 'on') return rec.current?.stop()
    if (mic === 'writing') return
    setFileNote('')
    try {
      const r = await startRecording()
      rec.current = r
      setMic('on')
      const f = await r.done
      if (f) await sendAudio(f)
      else setFileNote('التسجيل قصير أوي. دوس 🎤، اتكلم، وبعدين دوس ■.')
    } catch (e) {
      setFileNote(micError(e))
    } finally {
      rec.current = null
      setMic('off')
    }
  }

  async function sendAudio(f: File) {
    setMic('writing')
    try {
      const r = await aiApi.stt(f)
      const said = cleanSpeech(r.text)
      if (said) {
        setText((t) => (t ? t + ' ' : '') + said)
        setFileNote('راجع النص وصلّحه لو محتاج، وبعدين Enter.')
        box.current?.focus()
      }
      else setFileNote('ماسمعتش كلام واضح. جرّب تاني وقرّب من الميكروفون.')
      setLast(null)
    } catch (e) {
      setFileNote(`الصوت ماتحولش لنص. ${aiErrorMessage(e)}`)
      setLast(lostCall(e))
    } finally {
      setMic('off')
    }
  }

  function PassportTable({ i, rows, metas }: { i: number; rows: PassportRow[]; metas: ScanMeta[] }) {
    const issues: Issue[][] = rows.map((r, j) => checkRow(r, metas[j] ?? {}, rows))
    const isAcc = (j: number) => accepted.has(`${i}-${j}`)
    const held = issues.map((x) => holding(x).length > 0)
    const withIssues = held.filter(Boolean).length
    const look = issues.filter((x, j) => !held[j] && x.some((y) => !y.specimen)).length
    const samples = metas.filter((x) => x.specimen).length
    const clean = rows.length - withIssues - look
    const kept = rows.filter((_, j) => held[j] && isAcc(j)).length
    const flagged = withIssues - kept // still waiting for a decision
    const only = onlyIssues.get(i) // the rows chosen when the filter was pressed, so a row does not disappear while it is being corrected
    const shown = rows.map((_, j) => j).filter((j) => !only || only.includes(j))
    const fixable = rows.map((_, j) => j).filter((j) => held[j] && !isAcc(j) && !!rows[j].passport_no)
    return (
      <>
        <div className="row small">
          <span className="as-pill as-ok">✓ {clean} سليم</span>
          {samples > 0 && <span className="as-pill as-look">{samples} عينة SPECIMEN</span>}
          {look > 0 && <span className="as-pill as-look">👁 {look} بص على الاسم</span>}
          {flagged > 0 && <span className="as-pill as-bad">! {flagged} محتاج مراجعة</span>}
          {kept > 0 && <span className="as-pill as-kept">⚠ {kept} اتسجل رغم التنبيه</span>}
          {(only || withIssues + look > 0) && (
            <button
              className="as-link"
              onClick={() =>
                setOnlyIssues((s) => {
                  const n = new Map(s)
                  if (!n.delete(i)) n.set(i, rows.map((_, j) => j).filter((j) => issues[j].some((y) => !y.specimen)))
                  return n
                })
              }
            >
              {only ? `اعرض الكل (${rows.length})` : 'اعرض اللي فيه مشاكل بس'}
            </button>
          )}
        </div>
        <p className="small as-look-note">راجع الأسماء بعينك على الجواز: الأرقام والتواريخ ليها رقم تحقق في الجواز، الأسماء لأ. أي خانة تقدر تكتب فيها على طول.</p>
        {/* Left to right, same order as the Excel sheet (A..G). The # column is not copied. */}
        <div className="as-table-wrap" dir="ltr">
          <table className="as-table">
            <thead>
              <tr>
                <th>#</th>
                {columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((j) => {
                const r = rows[j]
                const iss = issues[j]
                const badFields = new Set(iss.map((x) => x.field))
                return [
                  <tr key={j} className={!iss.length ? 'as-row-ok' : !held[j] ? 'as-row-look' : isAcc(j) ? 'as-row-kept' : 'as-row-bad'}>
                    <td className="as-num" title={metas[j]?.file}>{j + 1}</td>
                    {columns.map((c) => (
                      <td key={c.key} className={badFields.has(c.key) ? 'as-cell-bad' : undefined}>
                        <input className="code" aria-label={`${c.label} ${j + 1}`} value={r[c.key]} placeholder={c.key.endsWith('_date') ? 'dd/mm/yyyy' : ''} spellCheck={false}
                          style={{ minWidth: `max(${c.key === 'sex' ? 36 : 90}px, ${r[c.key].length + 3}ch)` }}
                          onChange={(e) => editCell(i, j, c.key, e.target.value)} />
                      </td>
                    ))}
                  </tr>,
                  iss.length > 0 && (
                    <tr key={`${j}-why`} className={!held[j] ? 'as-why as-why-look' : isAcc(j) ? 'as-why as-why-kept' : 'as-why'}>
                      <td />
                      <td colSpan={columns.length} dir="rtl">
                        {held[j] && isAcc(j) && <strong>اتسجل رغم التنبيه: </strong>}
                        {iss.map((x) => x.message).join(' · ')}{' '}
                        {held[j] && <button className="as-link" onClick={() => toggleAccept(`${i}-${j}`)}>
                          {isAcc(j) ? 'إلغاء' : 'سجّله برضه'}
                        </button>}
                      </td>
                    </tr>
                  ),
                ]
              })}
            </tbody>
          </table>
        </div>
        {flagged > 0 && (
          <div className="row small">
            <span className="as-warn">{flagged} جواز لسه محتاج مراجعة، وماتستخدمهوش لحد ما تصلّحه أو تقبله.</span>
            {fixable.length > 1 && <button className="as-link" onClick={() => setAccepted((s) => new Set([...s, ...fixable.map((j) => `${i}-${j}`)]))}>راجعتهم كلهم، اقبل {fixable.length}</button>}
          </div>
        )}
        <button className="as-link small" onClick={() => copyRows(i, rows, flagged)}>
          {copied === i ? '✓ اتنسخ. الصقه في خانة A في الشيت' : `📋 أو انسخ الصفوف (${rows.length})`}
        </button>
      </>
    )
  }

  const lastMsg = msgs[msgs.length - 1]
  const line = !job && !recording && lastMsg?.role === 'bot' && lastMsg.ai ? handOver(lastMsg.ai.answer) : ''
  return (
    <div className="as-page">
      <div className="row small">
        <span className={'as-pill ' + (health && health.chat !== false ? 'as-ok' : 'as-bad')}>{checking ? '… بشوف الاتصال' : `● ${healthNote(health)}`}</span>
        {!checking && health?.passports !== undefined && <span className={'as-pill ' + (health.passports ? 'as-ok' : 'as-bad')}>{health.passports ? '● قراية الجوازات شغالة' : '● قارئ الجوازات مش متسطب'}</span>}
        {!checking && health?.voice === false && <span className="as-pill as-look">🎤 الصوت من النوتبوك بس</span>}
        <button className="as-link" disabled={checking} onClick={() => void checkHealth()}>تحديث</button>
        {checkedAt && !checking && <span className="muted" role="status">اتفحص <span className="code">{checkedAt}</span></span>}
      </div>
      {msgs.length === 0 ? (
        <div className="as-hello">
          <AbuSamraPair state={state} speaker={speaker} turn={turn} size={150} />
          <h1>أبو سمرة</h1>
          <p className="muted">أهلاً، أقدر أساعدك في إيه النهارده؟</p>
          <p className="small muted" aria-live="polite">{stateLabel[state]}</p>
        </div>
      ) : (
        <>
        <div className="as-who">
          <AbuSamraPair state={state} speaker={speaker} turn={turn} size={56} />
          <div>
            <strong aria-live="polite">{stateLabel[state]}</strong>
            {line && <div className="small muted">{line}</div>}
          </div>
        </div>
        <div className="as-list">
          {msgs.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="as-user">
                {m.text && <div>{m.text}</div>}
                {m.photos && m.photos.length > 0 && <PhotoStrip files={m.photos} states={m.states} />}
              </div>
            ) : (
              <div key={i} className="as-bot">
                <div className="as-said">
                  {(m.who === 'both' ? (['bird', 'passport'] as const) : m.who ? [m.who] : []).map((look) => (
                    <AbuSamraCharacter key={look} look={look} state="idle" size={38} still />
                  ))}
                  <div className="as-text">{m.text}</div>
                </div>
                {/* Called as a function (not <PassportTable/>), so inputs keep focus while typing */}
                {(() => {
                  const asked = msgs[i - 1]
                  if (asked?.role !== 'user' || !asked.states || (!m.rows && !(busy && i === msgs.length - 1))) return null
                  const left = m.rows?.filter((r, j) => !accepted.has(`${i}-${j}`) && holding(checkRow(r, m.metas?.[j] ?? {}, m.rows!)).length > 0).length
                  return <PassportFlow states={asked.states} review={left} copied={m.copied} />
                })()}
                {m.rows && PassportTable({ i, rows: m.rows, metas: m.metas ?? [] })}
                {m.ai && <AiSteps answer={m.ai.answer} seconds={m.ai.seconds} />}
              </div>
            ),
          )}
        </div>
        </>
      )}

      <div className="as-dock">
      <div className={'as-box' + (dragging ? ' as-drop' : '')}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files) }}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void addFiles(e.clipboardData.files) } }}>
        {files.length > 0 && (
          <>
            <PhotoStrip files={files} onRemove={(i) => setFiles((fs) => fs.filter((_, k) => k !== i))} />
            <div className="row small">
              <span>{files.length} صورة جاهزة. دوس Enter أو ↑ عشان أبو سمرة يقراها.</span>
              <button className="as-link" onClick={() => setFiles([])}>شيل الكل</button>
            </div>
          </>
        )}
        {fileNote && <p className="as-warn small" role="alert">{fileNote}</p>}
        {mic === 'on' && rec.current && <MicWave analyser={rec.current.analyser} />}
        <textarea
          ref={box}
          rows={1}
          placeholder={mic === 'on' ? 'بسمعك... دوس ■ لما تخلص' : mic === 'writing' ? 'بحوّل الصوت لنص...' : 'اكتب لأبو سمرة...'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // isComposing: the keyboard is still building a word, so Enter belongs to it
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="as-actions">
          <div className="as-add">
            <button className="as-round" onClick={() => setAddMenu((v) => !v)} aria-label="إضافة ملفات">
              +
            </button>
            {addMenu && (
              <div className="as-menu">
                <button onClick={() => { setAddMenu(false); fileInput.current?.click() }}>📎 ملف (صور أو صوت)</button>
                <button onClick={() => { setAddMenu(false); folderInput.current?.click() }}>📁 فولدر كامل</button>
              </div>
            )}
          </div>
          <input
            ref={folderInput}
            type="file"
            hidden
            // Folder pick: every image inside the folder
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []), true)
              e.target.value = ''
            }}
          />
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="image/*,.jfif,.wav,.mp3,.m4a,.ogg"
            hidden
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
          <div className="row">
            <button
              className={'as-round' + (mic === 'on' ? ' as-rec' : '')}
              onClick={() => void toggleMic()}
              disabled={mic === 'writing'}
              title={mic === 'on' ? 'وقّف التسجيل' : 'اتكلم'}
              aria-label={mic === 'on' ? 'وقّف التسجيل' : 'سجّل صوتك'}
            >
              {mic === 'on' ? '■' : '🎤'}
            </button>
            {busy ? (
              <button className="as-send" onClick={() => running.current?.abort()} title="وقّف" aria-label="وقّف أبو سمرة">■</button>
            ) : (
              <button className="as-send" onClick={() => void send()} disabled={!text.trim() && files.length === 0} aria-label="إرسال">↑</button>
            )}
          </div>
        </div>
      </div>
      <p className="as-note small muted">أبو سمرة ممكن يغلط. راجع البيانات قبل ما تستخدمها. جرّبه بصور SPECIMEN بس.</p>
      </div>
      <div ref={end} />
    </div>
  )
}
