// Abu Samra's two friends, the bird and the passport: plain SVG in the brand colours, no image files and no library.
// Each one has every state; the eyes and the small sign beside it change with the state.
import { stateLabel, type AbuSamraLook, type AbuSamraState } from './states'
import './character.css'

/** moving = the friend who is not speaking: the bird flies, the passport opens and closes. */
function Bird({ moving }: { moving: boolean }) {
  return (
    <>
      {moving ? (
        <>
          <path className="ac-gold-deep" d="M48 101 l-3 8 9 -4 z M72 101 l3 8 -9 -4 z" />
          <path className="ac-gold-deep ac-wing-l" d="M34 66 C20 50 4 46 -6 50 C-2 58 0 62 4 65 C2 68 4 74 10 76 C10 82 20 88 32 86 Z" />
          <path className="ac-gold-deep ac-wing-r" d="M86 66 C100 50 116 46 126 50 C122 58 120 62 116 65 C118 68 116 74 110 76 C110 82 100 88 88 86 Z" />
        </>
      ) : (
        <path className="ac-gold-deep" d="M46 100 L40 113 L54 109 Z M74 100 L80 113 L66 109 Z" />
      )}
      <ellipse className="ac-gold" cx="60" cy="74" rx="33" ry="32" />
      {!moving && <path className="ac-gold-deep" d="M29 62 C15 74 18 94 32 99 C36 88 35 74 29 62 Z M91 62 C105 74 102 94 88 99 C84 88 85 74 91 62 Z" />}
      <ellipse className="ac-beige" cx="60" cy="82" rx="20" ry="21" />
      <path className="ac-line-gold" d="M52 80 l4 4 4 -4 M60 80 l4 4 4 -4 M56 90 l4 4 4 -4" />
      <path className="ac-gold-light" d="M56 15 C60 5 72 4 79 9 C73 11 68 15 66 21 Z" />
      <circle className="ac-blue" cx="60" cy="42" r="29" />
      <path className="ac-beige" d="M35 48 C35 34 50 32 60 41 C70 32 85 34 85 48 C85 62 73 69 60 69 C47 69 35 62 35 48 Z" />
      <path className="ac-gold-light ac-outline" d="M53 51 C56 47 64 47 67 51 C67 58 66 62 61 70 C60 63 53 60 53 51 Z" />
    </>
  )
}

/** The pages under the cover; the cover itself (with the face) is drawn after them, so it can open. */
function PassportPages() {
  return (
    <>
      <path className="ac-line-limb" d="M44 102 v11 M76 102 v11 M24 66 C12 68 9 78 13 84 M96 66 C108 68 111 58 107 50" />
      <rect className="ac-beige ac-edge" x="26" y="9" width="73" height="95" rx="9" />
      <rect className="ac-gold-light" x="36" y="24" width="22" height="27" rx="4" />
      <path className="ac-line-gold" d="M66 28 h24 M66 37 h24 M66 46 h16 M36 64 h54 M36 73 h54 M36 82 h54 M36 91 h34" />
    </>
  )
}

function PassportCover() {
  return (
    <>
      <rect className="ac-blue" x="22" y="7" width="70" height="99" rx="10" />
      <path className="ac-line-navy" d="M31 10 V103" />
      <path className="ac-line-light" d="M51 27 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0 h20 M61 17 c-6 6 -6 14 0 20 c6 -6 6 -14 0 -20 M44 91 h35 M44 98 h24" />
      <rect className="ac-beige" x="38" y="43" width="47" height="39" rx="13" />
    </>
  )
}

function Eyes({ x: xs, y, state }: { x: [number, number]; y: number; state: AbuSamraState }) {
  if (state === 'offline') return <path className="ac-line-navy" d={xs.map((x) => `M${x - 5} ${y} h10`).join(' ')} />
  if (state === 'answering') return <path className="ac-line-navy" d={xs.map((x) => `M${x - 5} ${y + 2} q5 -8 10 0`).join(' ')} />
  // where he looks: up when thinking, down at the paper when reading
  const dy = state === 'thinking' ? -4 : state === 'reading' ? 2 : -2
  return (
    <g className="ac-eyes">
      {xs.map((x) => (
        <g key={x}>
          <circle className="ac-navy" cx={x} cy={y} r="6" />
          <circle className="ac-white" cx={x + 1.5} cy={y + dy} r="2.1" />
        </g>
      ))}
      {state === 'unknown' && <path className="ac-line-navy" d={`M${xs[0] - 6} ${y - 9} l10 -3 M${xs[1] - 4} ${y - 12} l10 3`} />}
    </g>
  )
}

/** The passport's mouth. The bird has a beak instead. */
function Mouth({ state }: { state: AbuSamraState }) {
  const d = state === 'unknown' || state === 'offline' ? 'M57 75 h9' : state === 'listening' ? 'M59 74 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0' : 'M56 72 q5.5 6 11 0'
  return <path className="ac-line-navy" d={d} />
}

/** The small sign at the top right corner. */
function Sign({ state }: { state: AbuSamraState }) {
  switch (state) {
    case 'listening':
      return <path className="ac-line-sign ac-pulse" d="M106 32 q6 8 0 16 M113 26 q11 14 0 28" />
    case 'thinking':
      return (
        <g className="ac-dots">
          <circle className="ac-gold" cx="104" cy="24" r="3.5" />
          <circle className="ac-gold" cx="114" cy="18" r="3.5" />
          <circle className="ac-gold" cx="124" cy="24" r="3.5" />
        </g>
      )
    case 'reading':
      return (
        <g>
          <rect className="ac-white ac-outline" x="100" y="16" width="25" height="32" rx="3" />
          <circle className="ac-gold" cx="112.5" cy="26" r="4" />
          <path className="ac-line-gold" d="M105 36 h15 M105 41 h15" />
          <path className="ac-line-sign ac-scan" d="M98 20 h29" />
        </g>
      )
    case 'answering':
      return (
        <g>
          <path className="ac-white ac-outline" d="M98 20 q8 -4 14 1 q6 -5 14 -1 v22 q-8 -4 -14 1 q-6 -5 -14 -1 Z M112 21 v22" />
          <path className="ac-line-ok" d="M116 31 l3 3 5 -7" />
        </g>
      )
    case 'unknown':
      return <text className="ac-q" x="114" y="40" textAnchor="middle">؟</text>
    default:
      return null
  }
}

const lookName = { bird: 'الطائر', passport: 'الجواز' }

interface Props {
  look: AbuSamraLook
  state: AbuSamraState
  size?: number
  /** The other friend is speaking: fly, or open and close. */
  moving?: boolean
  /** A small picture beside a message: no motion and no sign. */
  still?: boolean
}

export function AbuSamraCharacter({ look, state, size = 120, moving = false, still = false }: Props) {
  const cls = ['ac', `ac-${look}`, still ? 'ac-still' : `ac-${state}`, moving && 'ac-moving'].filter(Boolean).join(' ')
  return (
    <svg className={cls} width={size} height={size} viewBox="-8 0 136 120" role="img" aria-label={`${lookName[look]}: ${stateLabel[state]}`}>
      <g className="ac-body">
        {look === 'bird' ? (
          <>
            <Bird moving={moving} />
            <Eyes x={[47, 73]} y={47} state={state} />
          </>
        ) : (
          <>
            <PassportPages />
            <g className="ac-cover">
              <PassportCover />
              <Eyes x={[51, 72]} y={61} state={state} />
              <Mouth state={state} />
            </g>
          </>
        )}
      </g>
      {!moving && !still && <Sign state={state} />}
    </svg>
  )
}
