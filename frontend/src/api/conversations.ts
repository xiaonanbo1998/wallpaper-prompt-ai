import { getJSON, sendJSON } from './client'
import type { ConversationDTO, ConversationDetailDTO } from '../types'

export const listConversations = (query = '') =>
  getJSON<ConversationDTO[]>(`/conversations${query ? `?query=${encodeURIComponent(query)}` : ''}`)
export const createConversation = (title?: string) =>
  sendJSON<ConversationDTO>('/conversations', 'POST', { title: title ?? '新会话' })
export const getConversation = (id: number) =>
  getJSON<ConversationDetailDTO>(`/conversations/${id}`)
export const patchConversation = (id: number, patch: { title?: string; pinned?: boolean }) =>
  sendJSON<ConversationDTO>(`/conversations/${id}`, 'PATCH', patch)
export const deleteConversation = (id: number) =>
  sendJSON<{ ok: boolean }>(`/conversations/${id}`, 'DELETE', null)
