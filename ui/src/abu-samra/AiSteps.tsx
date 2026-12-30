// "وصل للإجابة إزاي": the real steps of one answer, then its sources with the search score.
import type { AiChatAnswer } from '../api/ai'
import { isTextSource, toSteps } from './answerSteps'

export function AiSteps({ answer, seconds }: { answer: AiChatAnswer; seconds: number }) {
  const steps = toSteps(answer)
  const sources = answer.sources ?? []
  if (steps.length === 0) return null
  return (
    <section className="as-how" aria-label="وصل للإجابة إزاي">
      <div className="row small muted">
        <strong>وصل للإجابة إزاي</strong>
        <span>الوقت من الإرسال للرد: <span className="code">{seconds.toFixed(1)}</span> ثانية</span>
      </div>
      <ol className="as-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.ok ? 'as-step' : 'as-step as-step-no'} style={{ animationDelay: `${i * 0.18}s` }}>
            <span aria-hidden="true">{s.icon}</span>
            <strong>{s.title}</strong>
            <span className="small">{s.detail}</span>
            {s.code && <span className="code small">{s.code}</span>}
          </li>
        ))}
      </ol>
      {sources.length > 0 && (
        <details className="small">
          <summary>المصادر ({sources.length})</summary>
          <ul className="as-sources">
            {sources.map((s, i) => (
              <li key={i}>
                <strong>{s.source || s.id}</strong>
                {s.section && s.section !== s.id && <span> · {s.section}</span>}
                {s.clauses && <span> · البند {s.clauses}</span>}
                {isTextSource(s) && s.score !== undefined && (
                  <span className="muted"> · درجة البحث <span className="code">{s.score.toFixed(2)}</span></span>
                )}
              </li>
            ))}
          </ul>
          {sources.some((s) => s.score !== undefined) && (
            <p className="muted">درجة البحث بترتّب البنود حسب قربها من السؤال. مش نسبة مئوية لصحة الإجابة.</p>
          )}
        </details>
      )}
    </section>
  )
}
