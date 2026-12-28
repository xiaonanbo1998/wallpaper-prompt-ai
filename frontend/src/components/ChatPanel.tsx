import { Button, Upload, message } from 'antd'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import PurposeTag, { type ImagePurpose } from './PurposeTag'
import ResultCard from './ResultCard'
import SuggestionCard from './SuggestionCard'
import { useChatStream } from '../hooks/useChatStream'
import { useConversationStore } from '../stores/conversationStore'
import { useConfigStore } from '../stores/configStore'
import type { ImageConfig } from '../stores/configStore'

const API_BASE = '/api'

export interface UploadedImage {
  id: string
  description: string
  purpose: ImagePurpose
}

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [imageIds, setImageIds] = useState<UploadedImage[]>([])
  const [suggestion, setSuggestion] = useState<Partial<ImageConfig> | null>(null)
  const messages = useConversationStore((s) => s.messages)
  const loading = useConversationStore((s) => s.loading)
  const pendingDraftText = useConfigStore((s) => s.pendingDraftText)
  const takeDraftText = useConfigStore((s) => s.takeDraftText)
  const { streaming, stage, sendMessage, retry } = useChatStream(() =>
    message.success('提示词已生成'),
  )
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // 模板/参数面板点选后，把配置摘要填入输入框（可再编辑补充）
  useEffect(() => {
    if (pendingDraftText === null) return
    setText((cur) => {
      const prefix = takeDraftText() ?? ''
      // 已有同类前缀时替换而不是无限追加
      const stripped = cur.replace(/^按以下配置生成：.*?(?=（|$)/s, '').trimStart()
      return stripped ? `${prefix}\n${stripped}` : prefix
    })
    inputRef.current?.focus()
  }, [pendingDraftText, takeDraftText])

  const upload = async (file: File, purpose: ImagePurpose = 'analyze'): Promise<UploadedImage> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('purpose', 'analyze') // 后端统一分析；purpose 只在前端语义层
    const resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
    if (!resp.ok) {
      const detail = (await resp.json().catch(() => null))?.detail
      message.error(detail ?? '上传失败')
      throw new Error(detail ?? '上传失败')
    }
    const body = await resp.json()
    if (body.analysis?.suggested_config && purpose === 'analyze') {
      setSuggestion(body.analysis.suggested_config)
    }
    return { id: body.image_id as string, description: (body.analysis?.description as string) ?? '', purpose }
  }

  // 粘贴截图
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? [])[0]
      if (file?.type.startsWith('image/'))
        upload(file)
          .then((img) => setImageIds((v) => [...v, img]))
          .catch(() => {})
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const send = async () => {
    if (streaming) return
    if (!text.trim() && imageIds.length === 0) return
    await sendMessage(text, imageIds)
    setText('')
    setImageIds([])
  }

  return (
    <div className="chat-area">
      {suggestion && <SuggestionCard suggestion={suggestion} onClose={() => setSuggestion(null)} />}
      <div className="chat-messages">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'assistant'}`}>
            <div className="who">{m.role === 'user' ? '我' : '助手'}</div>
            {m.role === 'user' ? (
              <div>
                <div className="bubble">{m.text}</div>
                {m.images && m.images.length > 0 && (
                  <div className="thumb-row">
                    {m.images.map((url, idx) => (
                      <div key={url} className="thumb">
                        <img
                          src={url}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8 }}
                        />
                        <PurposeTag
                          value={((m.purposes?.[idx] ?? 'analyze') as ImagePurpose)}
                          readOnly
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : m.role === 'error' ? (
              <div className="bubble-error">
                {m.text}
                <Button size="small" onClick={retry}>
                  重试
                </Button>
              </div>
            ) : (
              <ResultCard prompt={m.text} tags={m.tags ?? []} />
            )}
          </div>
        ))}
        {loading && <div className="streaming-hint">加载会话中…</div>}
        {streaming && (
          <div className="streaming-hint">
            <span className="pulse" />
            {stage === 'parsing' ? '解析需求中…' : '生成中…'}
          </div>
        )}
      </div>
      <div className="input-area">
        {imageIds.length > 0 && (
          <div className="pending-thumbs">
            {imageIds.map((img, idx) => (
              <div key={img.id} className="pending-thumb">
                <img
                  src={`${API_BASE}/uploads/${img.id}`}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8 }}
                />
                <PurposeTag
                  value={img.purpose}
                  onChange={(v) =>
                    setImageIds((arr) => arr.map((x, i) => (i === idx ? { ...x, purpose: v } : x)))
                  }
                />
                <span
                  className="remove"
                  onClick={() => setImageIds((arr) => arr.filter((_, i) => i !== idx))}
                >
                  ✕
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="input-row">
          <Upload
            beforeUpload={(f) => {
              upload(f)
                .then((img) => setImageIds((v) => [...v, img]))
                .catch(() => {})
              return false
            }}
            showUploadList={false}
          >
            <button type="button" className="attach-btn">📎</button>
          </Upload>
          <div className="input-wrap">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              placeholder="描述你想要的壁纸，可粘贴截图（Ctrl+V）或拖拽图片"
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                const f = e.dataTransfer.files[0]
                if (f?.type.startsWith('image/')) {
                  e.preventDefault()
                  try {
                    const img = await upload(f)
                    setImageIds((v) => [...v, img])
                  } catch {
                    /* 错误已在 upload 中提示 */
                  }
                }
              }}
              onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <div className="input-hint">Enter 发送 · Shift+Enter 换行 · 每张图片可单独切换用途</div>
          </div>
          <button type="button" className="btn-send" disabled={streaming} onClick={send}>
            {streaming ? '生成中' : '发送'}
          </button>
        </div>
      </div>
    </div>
  )
}
