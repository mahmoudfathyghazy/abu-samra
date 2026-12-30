// The one place that calls the AI service. Always through /api (see vite.config.ts), so there is no address and no key here.

/** status 0 = the call did not reach anything. code = the "error" field of the service, or null. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  constructor(status: number, code: string | null, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, init)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, null, 'network')
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const b = body as { error?: string; message?: string } | null
    throw new ApiError(res.status, b?.error ?? null, b?.message ?? `HTTP ${res.status}`)
  }
  if (body === null) throw new ApiError(0, null, 'not JSON') // a page of something else, not the service
  return body as T
}
