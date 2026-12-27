import { useCallback, useState } from 'react'
import { useConfigStore } from '../stores/configStore'

export interface UploadedImage {
  id: string
  description: string
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'error'
  text: string
  images?: string[] // /api/uploads/{id} URL
}

export type ChatStage = 'parsing' | 'drafting'

interface SSEPayload {
  stage?: string
  prompt?: string
  message?: string
}

function buildBody(text: string, images: UploadedImage[]) {
  const { config, targetModel, llmName } = useConfigStore.getState()
  const descs = images.filter((i) => i.description).map((i) => i.description).join('；')
  const image_description = descs ? `参考图片画面描述：${descs}` : ''
  return {
    image_config: config,
    dialogue: text,
    image_description,
    target_model: targetModel,
    llm_name: llmName || undefined,
  }
}

const API_BASE = '/api'

export function useChatStream(onFinal: (prompt: string) => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [stage, setStage] = useState<ChatStage | null>(null)
  const [lastInput, setLastInput] = useState<{ text: string; images: UploadedImage[] } | null>(
    null,
  )

  const sendMessage = useCallback(
    async (text: string, images: UploadedImage[] = []) => {
      setLastInput({ text, images })
      setMessages((m) => [
        ...m,
        { role: 'user', text, images: images.map((i) => `${API_BASE}/uploads/${i.id}`) },
      ])
      setStreaming(true)
      setStage(null)
      try {
        const resp = await fetch(`${API_BASE}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildBody(text, images)),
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
          for (const block of blocks) handleBlock(block, setMessages, onFinal, setStage)
        }
        const leftover = buf
          .split(/\r?\n\r?\n/)
          .find((b) => b.includes('event: ') && b.includes('data: '))
        if (leftover) handleBlock(leftover, setMessages, onFinal, setStage)
      } catch (e) {
        setMessages((m) => [...m, { role: 'error', text: `网络错误：${e}` }])
      } finally {
        setStreaming(false)
        setStage(null)
      }
    },
    [onFinal],
  )

  const retry = useCallback(() => {
    if (lastInput) sendMessage(lastInput.text, lastInput.images)
  }, [lastInput, sendMessage])

  return { messages, streaming, stage, sendMessage, retry }
}

function handleBlock(
  block: string,
  setMessages: (f: (m: ChatMessage[]) => ChatMessage[]) => void,
  onFinal: (p: string) => void,
  setStage: (s: ChatStage | null) => void,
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
  if (event === 'stage') {
    setStage(payload.stage === 'parsing' || payload.stage === 'drafting' ? payload.stage : null)
  } else if (event === 'final') {
    const prompt = payload.prompt
    if (typeof prompt === 'string') {
      setMessages((m) => [...m, { role: 'assistant', text: prompt }])
      onFinal(prompt)
    }
  } else if (event === 'error') {
    setMessages((m) => [...m, { role: 'error', text: `生成失败：${payload.message ?? '未知错误'}` }])
  }
}
