// Turns one chat answer into the steps the page shows. Only what the AI service sent back (tool_calls, sources, confidence):
// nothing is guessed, and a missing field is simply not shown. Tested in test/answerSteps.test.ts.
import type { AiChatAnswer, AiSource } from '../api/ai'
import type { AbuSamraState, Speaker } from './character/states'

export interface AiStep { icon: string; title: string; detail: string; code?: string; ok: boolean }

/** A rules or document source has clauses or a search score; a database source has neither. */
export const isTextSource = (s: AiSource) => s.score !== undefined || Boolean(s.clauses)

export function answerState(a: AiChatAnswer): AbuSamraState {
  return a.confidence === 'none' ? 'unknown' : 'answering'
}

/** Who speaks, from where the answer really came: rules and documents = the passport, everything else = the bird. */
export function answerSpeaker(a: AiChatAnswer): Speaker {
  const sources = a.sources ?? []
  if (a.confidence === 'none' || !sources.some(isTextSource)) return 'bird'
  const numbers = (a.tool_calls ?? []).some((c) => c.name === 'run_query' && c.ok !== false)
  return numbers ? 'both' : 'passport'
}

/** The short line under the friends. Fixed text of the page, not written by the AI. */
export function handOver(a: AiChatAnswer): string {
  if (a.confidence === 'none') return 'الجواز: «معنديش بند أأكد بيه.» الطائر: «يبقى ما نخمّنش.»'
  const who = answerSpeaker(a)
  if (who === 'both') return 'الجواز: «القواعد عليّا.» الطائر: «والأرقام عليّا.»'
  if (who === 'passport') return 'الطائر: «دي عندك يا جواز.» الجواز: «لقيتها في المستندات.»'
  const numbers = (a.tool_calls ?? []).some((c) => c.name === 'run_query' && c.ok !== false)
  return numbers ? 'الجواز: «دي أرقام.» الطائر: «جبتها من قاعدة البيانات.»' : ''
}

function queryCode(args: unknown): string | undefined {
  const a = (args ?? {}) as { name?: unknown; params?: unknown }
  if (typeof a.name !== 'string') return undefined
  const params = a.params && typeof a.params === 'object' ? Object.entries(a.params) : []
  return `${a.name}(${params.map(([k, v]) => `${k}: ${String(v)}`).join(', ')})`
}

export function toSteps(a: AiChatAnswer): AiStep[] {
  const found = (a.sources ?? []).filter(isTextSource).length
  const steps: AiStep[] = (a.tool_calls ?? []).map((c) => {
    const ok = c.ok !== false
    if (c.name === 'search_rules')
      return {
        icon: '🔎', title: 'دوّر في الضوابط', ok: a.confidence !== 'none' || (ok && found > 0), // a numbers question needs no article: not a problem
        detail: found ? `استخدم ${found === 1 ? 'مصدر واحد' : `${found} مصادر`}` : 'مفيش بند اتستخدم في الرد',
      }
    if (c.name === 'run_query')
      return { icon: '🗄️', title: 'سأل قاعدة البيانات', ok, detail: ok ? 'استعلام للقراءة بس' : 'الاستعلام ما اتنفذش', code: queryCode(c.args) }
    return { icon: '🛠️', title: c.name, ok, detail: ok ? 'اتنفذ' : 'ما اتنفذش' }
  })
  if (a.confidence === 'high') steps.push({ icon: '✍️', title: 'كتب الرد', ok: true, detail: 'من نتيجة الخطوات دي' })
  if (a.confidence === 'none') steps.push({ icon: '✋', title: 'وقف', ok: false, detail: 'مفيش إجابة مؤكدة' })
  return steps
}
