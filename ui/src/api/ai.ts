// The calls of the AI service. Shapes: service/README section of the main README.
import { call } from './client'

/** What works right now. The notebook only says status, so a missing field means "not said". */
export interface AiHealth { status: string; chat?: boolean; passports?: boolean; voice?: boolean }
export interface AiChatTurn { role: 'user' | 'assistant'; content: string }
export interface AiSource { id?: string; source?: string; section?: string; clauses?: string; score?: number }
export interface AiToolCall { name: string; args?: unknown; ok?: boolean }
export interface AiChatAnswer { answer: string; sources?: AiSource[]; tool_calls?: AiToolCall[]; confidence?: 'high' | 'none' }

/** What the passport reader gives back for one photo. Dates are yyyy-mm-dd (or null when not read). */
export interface AiPassportResult {
  is_passport: boolean
  /** The country code is not a real one: a sample passport. */
  specimen?: boolean
  quality_ok: boolean
  quality_issues?: string[]
  fields: {
    surname?: string | null
    given_names?: string | null
    passport_no?: string | null
    nationality?: string | null
    birth_date?: string | null
    sex?: string | null
    expiry_date?: string | null
  }
  mrz_valid: boolean
  checks?: { name: string; ok: boolean }[]
  needs_review?: string[]
}

function fileForm(file: File) {
  const form = new FormData()
  form.append('file', file, file.name)
  return form
}

export const aiApi = {
  health: () => call<AiHealth>('/health'),
  chat: (question: string, history: AiChatTurn[], signal?: AbortSignal) =>
    call<AiChatAnswer>('/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, history }), signal }),
  passport: (file: File, signal?: AbortSignal) => call<AiPassportResult>('/ai/passport', { method: 'POST', body: fileForm(file), signal }),
  stt: (file: File) => call<{ text: string; language?: string; seconds?: number }>('/ai/stt', { method: 'POST', body: fileForm(file) }),
}
