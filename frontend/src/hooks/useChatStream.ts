import { useCallback, useRef, useState } from 'react'
import { useConfigStore, type ImageConfig } from '../stores/configStore'
import { useConversationStore } from '../stores/conversationStore'
import type { UploadedImage } from '../api/uploads'

export type { UploadedImage }

export interface ChatMessage {
  role: 'user' | 'assistant' | 'error'
  text: string
  images?: string[] // /api/uploads/{id} URL
  purposes?: string[]
  tags?: { key: string; label: string }[]
  streaming?: boolean // 流式中的助手占位消息（final 到达后转正）| error 打字机进行中
}

export type ChatStage = 'parsing' | 'drafting'

interface SSEPayload {
  stage?: string
  prompt?: string
  message?: string
  text?: string // delta 增量
  conversation_id?: number
}

const API_BASE = '/api'

// 追加一条消息到当前会话（hook 与 SSE 回调共用；含 error 角色等仅前端存在的形态）
const append = (msg: ChatMessage) =>
  useConversationStore.setState((s) => ({ messages: [...s.messages, msg] }))

// 流式期间把增量拼进「流式中的助手消息」：没有则先占位一条（含发送时刻参数 tags），
// 切换会话/重拉时由守卫保证不再写入
const appendDelta = (text: string, tags: { key: string; label: string }[]) => {
  useConversationStore.setState((s) => {
    const last = s.messages[s.messages.length - 1]
    if (last && last.role === 'assistant' && last.streaming) {
      const updated = { ...last, text: last.text + text }
      return { messages: [...s.messages.slice(0, -1), updated] }
    }
    return { messages: [...s.messages, { role: 'assistant', text, tags, streaming: true } as ChatMessage] }
  })
}

// 错误消息打字机：整条 error 以流式节奏出现（bug 反馈：错误提示也要流式输出）
const appendErrorStreaming = (text: string, guarded: () => boolean) => {
  const error: ChatMessage = { role: 'error', text: '', streaming: true }
  append(error)
  let currentError = error
  let i = 0
  const tick = () => {
    if (!guarded()) return
    // 每 tick 输出 2 个字符，约 30ms 一跳；期间会话切换由 guarded 消息丢弃逻辑兜底
    i = Math.min(i + 2, text.length)
    useConversationStore.setState((s) => {
      const last = s.messages[s.messages.length - 1]
      if (last !== currentError || !last.streaming) return s
      const updated = { ...last, text: text.slice(0, i) }
      currentError = updated
      return { messages: [...s.messages.slice(0, -1), updated] }
    })
    if (i < text.length) setTimeout(tick, 30)
    else
      useConversationStore.setState((s) => {
        const last = s.messages[s.messages.length - 1]
        if (last === currentError && last.streaming) {
          currentError = { ...last, streaming: false }
          return { messages: [...s.messages.slice(0, -1), currentError] }
        }
        return s
      })
  }
  tick()
}

function buildBody(text: string, images: UploadedImage[], conversationId: number | null) {
  const { config, targetModel, llmName } = useConfigStore.getState()
  const descs = images.filter((i) => i.description).map((i) => i.description).join('；')
  return {
    image_config: config,
    dialogue: text,
    image_description: descs, // 后端 parse_config 统一加「参考图：」前缀
    image_ids: images.map((i) => i.id),
    target_model: targetModel,
    llm_name: llmName || undefined,
    conversation_id: conversationId ?? undefined,
  }
}

function tagsFromConfig(c: ImageConfig): { key: string; label: string }[] {
  return [
    { key: 'ar', label: c.aspect_ratio },
    { key: 'res', label: c.resolution },
    { key: 'style', label: c.style },
    { key: 'tone', label: c.color_tone },
    { key: 'tex', label: c.texture },
  ].filter((t) => t.label)
}

export function useChatStream(
  onFinal: (prompt: string) => void,
  onConversationId?: (conversationId: number | undefined) => void,
) {
  const [streaming, setStreaming] = useState(false)
  const [stage, setStage] = useState<ChatStage | null>(null)
  const [lastInput, setLastInput] = useState<{ text: string; images: UploadedImage[] } | null>(
    null,
  )
  // 发送时刻的参数快照，用于 assistant 结果卡片渲染 tags
  const lastConfig = useRef<{ key: string; label: string }[]>([])

  const sendMessage = useCallback(
    async (text: string, images: UploadedImage[] = []) => {
      const convId = useConversationStore.getState().currentId
      const conversation = { id: convId }
      // 竞态守卫快照：流式期间若发生会话切换（currentId 变化或重新拉取会话使 fetchSeq 递增），
      // 迟到的 final/error/网络错误不再 append 到已切换的会话
      const seq = useConversationStore.getState().fetchSeq
      lastConfig.current = tagsFromConfig(useConfigStore.getState().config)
      setLastInput({ text, images })
      append({
        role: 'user',
        text,
        images: images.map((i) => `${API_BASE}/uploads/${i.id}`),
        tags: lastConfig.current, // 发送时刻参数快照：气泡下方的配置 chips
      })
      setStreaming(true)
      setStage(null)
      try {
        const resp = await fetch(`${API_BASE}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildBody(text, images, convId)),
        })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        if (!resp.body) throw new Error('无响应流')
        const reader = resp.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          const blocks = buf.split(/\r?\n\r?\n/)
          buf = blocks.pop() ?? ''
          for (const block of blocks) {
            handleBlock(block, lastConfig.current, conversation, seq, onFinal, setStage, onConversationId)
          }
        }
        const leftover = buf
          .split(/\r?\n\r?\n/)
          .find((b) => b.includes('event: ') && b.includes('data: '))
        if (leftover) {
          handleBlock(leftover, lastConfig.current, conversation, seq, onFinal, setStage, onConversationId)
        }
      } catch (e) {
        // 与 SSE error/final 事件同一守卫：流式期间切换会话后，网络错误不应串进新会话
        const s = useConversationStore.getState()
        if (s.currentId === conversation.id && s.fetchSeq === seq) {
          appendErrorStreaming(`网络错误：${e}`, () => {
            const current = useConversationStore.getState()
            return current.currentId === conversation.id && current.fetchSeq === seq
          })
        }
      } finally {
        setStreaming(false)
        setStage(null)
      }
    },
    [onFinal, onConversationId],
  )

  // 重试：优先用本次会话内存里的 lastInput；刷新后为空则用 fallback
  // （由错误气泡前一条 user 消息重建），保证历史里的错误也能重试
  const retry = useCallback(
    (fallback?: { text: string; images: UploadedImage[] }) => {
      const input = fallback && lastInput?.text === fallback.text
        && fallback.images.every((image, i) => lastInput.images[i]?.id === image.id)
        && fallback.images.length === lastInput.images.length
        ? lastInput : fallback ?? lastInput
      if (input) sendMessage(input.text, input.images)
    },
    [lastInput, sendMessage],
  )

  return { streaming, stage, sendMessage, retry }
}

function handleBlock(
  block: string,
  tags: { key: string; label: string }[],
  conversation: { id: number | null },
  seq: number,
  onFinal: (p: string) => void,
  setStage: (s: ChatStage | null) => void,
  onConversationId?: (conversationId: number | undefined) => void,
) {
  const lines = block.split('\n')
  const event = lines.find((l) => l.startsWith('event: '))?.slice(7).trim()
  const data = lines
    .filter((l) => l.startsWith('data: '))
    .map((l) => l.slice(6))
    .join('\n')
  if (!event || !data) return
  let payload: SSEPayload
  try {
    payload = JSON.parse(data) as SSEPayload
  } catch {
    return
  }
  // 守卫：流式期间用户切换会话（currentId 变化或 selectConversation 重拉使 fetchSeq 递增）
  // 会覆盖 store.messages，此时 append 会把结果串进错误会话
  // （后端已持久化到发起会话，切回时由 selectConversation 重拉自愈）
  const guarded = () => {
    const s = useConversationStore.getState()
    return s.currentId === conversation.id && s.fetchSeq === seq
  }
  const bindConversation = (id?: number) => {
    if (conversation.id !== null || typeof id !== 'number' || !guarded()) return
    useConversationStore.getState().setCurrentFromFinal(id)
    conversation.id = id
  }
  if (event === 'stage') {
    if (guarded()) setStage(payload.stage === 'parsing' || payload.stage === 'drafting' ? payload.stage : null)
  } else if (event === 'delta') {
    if (payload.text && guarded()) appendDelta(payload.text, tags)
  } else if (event === 'final') {
    const prompt = payload.prompt
    if (typeof prompt === 'string') {
      if (guarded()) {
        // final 转正：替换流式占位消息（避免场景与参数拼接重复渲染两次）
        useConversationStore.setState((s) => {
          const last = s.messages[s.messages.length - 1]
          if (last && last.role === 'assistant' && last.streaming) {
            return { messages: [...s.messages.slice(0, -1), { ...last, text: prompt, streaming: false }] }
          }
          return { messages: [...s.messages, { role: 'assistant', text: prompt, tags }] }
        })
      }
      if (guarded()) onFinal(prompt)
      // 新会话首轮（convId 为 null）才把流式返回的 id 设为当前会话，避免打断用户已切换的目标
      bindConversation(payload.conversation_id)
      if (typeof payload.conversation_id === 'number') {
        useConversationStore.getState().loadConversations()
      }
      onConversationId?.(payload.conversation_id)
    }
  } else if (event === 'error') {
    bindConversation(payload.conversation_id)
    if (guarded()) {
      appendErrorStreaming(`生成失败：${payload.message ?? '未知错误'}`, guarded)
    }
    if (typeof payload.conversation_id === 'number') {
      useConversationStore.getState().loadConversations()
    }
  }
}
