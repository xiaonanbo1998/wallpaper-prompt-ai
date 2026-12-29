import { create } from 'zustand'
import {
  createConversation, deleteConversation, getConversation,
  listConversations, patchConversation,
} from '../api/conversations'
import type { ChatMessage } from '../hooks/useChatStream'
import type { ConversationDTO } from '../types'

interface ConversationState {
  conversations: ConversationDTO[]
  currentId: number | null
  // 渲染模型（含 error 角色、tags 等仅前端存在的形态），历史消息由 MessageDTO 归一而来
  messages: ChatMessage[]
  loading: boolean
  // selectConversation 竞态守卫：每次发起 GET 时递增，过期回填（seq !== fetchSeq）直接丢弃
  fetchSeq: number
  loadConversations: (query?: string) => Promise<void>
  selectConversation: (id: number) => Promise<void>
  newConversation: (title?: string) => Promise<number | null>
  renameConversation: (id: number, title: string) => Promise<void>
  pinConversation: (id: number, pinned: boolean) => Promise<void>
  removeConversation: (id: number) => Promise<void>
  setCurrentFromFinal: (id: number | null) => void
  reset: () => void
}

export const useConversationStore = create<ConversationState>((set, get) => ({
  conversations: [],
  currentId: null,
  messages: [],
  loading: false,
  fetchSeq: 0,
  loadConversations: async (query = '') => {
    try {
      const list = await listConversations(query)
      set({ conversations: list })
    } catch { /* 后端不可达保留现状 */ }
  },
  selectConversation: async (id) => {
    const seq = ++get().fetchSeq
    set({ currentId: id, loading: true })
    try {
      const detail = await getConversation(id)
      // 过期回填丢弃：GET 期间用户已切走（fetchSeq 被更新的 selectConversation 递增）
      if (seq !== get().fetchSeq) return
      // MessageDTO → 渲染模型：user 消息带发送时刻 image_config 快照 → 还原配置 tags（气泡/结果卡片）；
      // assistant / error 消息自身无快照，继承其前一条 user 消息的 tags（结果卡片/错误气泡对齐展示）
      let lastUserTags: { key: string; label: string }[] | undefined
      const messages: ChatMessage[] = detail.messages.map((m) => {
        const cfg = m.image_config ?? {}
        const tags = ([
          cfg.aspect_ratio && { key: 'ar', label: cfg.aspect_ratio },
          cfg.resolution && { key: 'res', label: cfg.resolution },
          cfg.style && { key: 'style', label: cfg.style },
          cfg.color_tone && { key: 'tone', label: cfg.color_tone },
          cfg.texture && { key: 'tex', label: cfg.texture },
        ].filter(Boolean) || []) as { key: string; label: string }[]
        if (m.role === 'user') lastUserTags = tags.length > 0 ? tags : undefined
        return {
          role: m.role,
          text: m.text,
          ...((m.role === 'assistant' || m.role === 'error') && lastUserTags
            ? { tags: lastUserTags }
            : tags.length > 0
              ? { tags }
              : {}),
          ...(m.image_ids.length > 0
            ? { images: m.image_ids.map((img) => `/api/uploads/${img}`) }
            : {}),
          ...(m.purposes.length > 0 ? { purposes: m.purposes } : {}),
        }
      })
      set({ messages })
    } catch {
      if (seq !== get().fetchSeq) return
      set({ currentId: null, messages: [] })
    } finally {
      if (seq === get().fetchSeq) set({ loading: false })
    }
  },
  newConversation: async (title) => {
    try {
      const conv = await createConversation(title)
      await get().loadConversations()
      await get().selectConversation(conv.id)
      return conv.id
    } catch { return null }
  },
  renameConversation: async (id, title) => {
    try {
      await patchConversation(id, { title })
      await get().loadConversations()
    } catch { /* message.error 在组件层做 */ }
  },
  pinConversation: async (id, pinned) => {
    try {
      await patchConversation(id, { pinned })
      await get().loadConversations()
    } catch { /* 同上 */ }
  },
  removeConversation: async (id) => {
    try {
      await deleteConversation(id)
      const idx = get().conversations.findIndex((c) => c.id === id)
      const rest = get().conversations.filter((c) => c.id !== id)
      // 焦点移到相邻会话（列表排序中紧随其后的一项；被删项是末项时取新末项）
      const next = rest[Math.min(idx, rest.length - 1)] ?? null
      if (get().currentId === id) {
        if (next) await get().selectConversation(next.id)
        else set({ currentId: null, messages: [] })
      }
      await get().loadConversations()
    } catch { /* 同上 */ }
  },
  setCurrentFromFinal: (id) => {
    if (id && get().currentId === null) set({ currentId: id })
  },
  reset: () => set({ conversations: [], currentId: null, messages: [] }),
}))
