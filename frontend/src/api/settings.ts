import { getJSON, sendJSON } from './client'

export interface KeyInfo {
  provider: string
  configured: boolean
  key: string | null
}

export const getKeys = () => getJSON<KeyInfo[]>('/settings/keys')

export async function saveKey(provider: string, key: string): Promise<void> {
  const resp = await fetch('/api/settings/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, key }),
  })
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({ detail: '请求失败' }))
    throw new Error(body.detail ?? `保存失败 (${resp.status})`)
  }
}

export const deleteKey = (provider: string) => sendJSON(`/settings/keys/${provider}`, 'DELETE', null)
