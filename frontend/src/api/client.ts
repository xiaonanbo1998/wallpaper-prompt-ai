export const API_BASE = '/api'

export async function getJSON<T>(path: string): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`)
  if (!resp.ok) throw new Error(`${resp.status}`)
  return resp.json()
}

export async function sendJSON<T>(path: string, method: string, body: unknown): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!resp.ok) throw new Error(`${resp.status}`)
  return resp.json()
}
