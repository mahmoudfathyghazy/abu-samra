import { describe, it, expect } from 'vitest'
import { answerSpeaker, answerState, handOver, toSteps } from '../abu-samra/answerSteps'
import type { AiChatAnswer } from '../api/ai'

const rule = { id: 'c1', source: 'umrah_1448', section: 'السكن', clauses: '12', score: 0.91 }

describe('steps of an answer', () => {
  it('rules + database: one step per tool call, then the answer', () => {
    const a: AiChatAnswer = {
      answer: 'x', confidence: 'high', sources: [rule, { id: 'departure_by_date', source: 'db', section: 'departure_by_date' }],
      tool_calls: [
        { name: 'search_rules', args: { query: 'q' }, ok: true },
        { name: 'run_query', args: { name: 'departure_by_date', params: { depart_date: '2027-05-01' } }, ok: true },
      ],
    }
    const s = toSteps(a)
    expect(s.map((x) => x.ok)).toEqual([true, true, true])
    expect(s[0].detail).toBe('استخدم مصدر واحد') // the database source is not counted as a rules source
    expect(s[1].code).toBe('departure_by_date(depart_date: 2027-05-01)')
    expect(answerState(a)).toBe('answering')
  })
  it('no source: he stops, and the search is not shown as a success', () => {
    const a: AiChatAnswer = { answer: 'x', confidence: 'none', sources: [], tool_calls: [{ name: 'search_rules', ok: true }] }
    expect(toSteps(a).map((x) => x.ok)).toEqual([false, false])
    expect(answerState(a)).toBe('unknown')
  })
  it('a refused query is shown as not done', () => {
    const a: AiChatAnswer = { answer: 'x', confidence: 'none', tool_calls: [{ name: 'run_query', args: { name: 'supplier_balances' }, ok: false }] }
    expect(toSteps(a)[0]).toMatchObject({ ok: false, detail: 'الاستعلام ما اتنفذش', code: 'supplier_balances()' })
  })
  it('an old service without details shows no steps', () => {
    expect(toSteps({ answer: 'x' })).toEqual([])
  })
  it('the speaker follows the real source', () => {
    const sql = { name: 'run_query', args: { name: 'x' }, ok: true }
    const search = { name: 'search_rules', ok: true }
    const db = { id: 'x', source: 'db', section: 'x' }
    const who = (a: Partial<AiChatAnswer>) => answerSpeaker({ answer: 'x', confidence: 'high', ...a })
    expect(who({ sources: [rule], tool_calls: [search] })).toBe('passport')
    expect(who({ sources: [db], tool_calls: [search, sql] })).toBe('bird')
    expect(who({ sources: [rule, db], tool_calls: [search, sql] })).toBe('both')
    expect(who({ sources: [rule], tool_calls: [search, { ...sql, ok: false }] })).toBe('passport')
    expect(who({ confidence: 'none', sources: [], tool_calls: [search] })).toBe('bird')
    expect(handOver({ answer: 'x' })).toBe('') // nothing known about the source: no line
  })
})
