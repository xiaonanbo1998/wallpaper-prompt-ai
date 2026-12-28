import { Button, Input, Upload, message } from 'antd'
import { useEffect, useState } from 'react'
import PurposeTag, { type ImagePurpose } from './PurposeTag'
import ResultCard from './ResultCard'
import SuggestionCard from './SuggestionCard'
import { useChatStream } from '../hooks/useChatStream'
import { useConversationStore } from '../stores/conversationStore'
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
  const { streaming, stage, sendMessage, retry } = useChatStream(() =>
    message.success('提示词已生成'),
  )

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
    <div className="flex flex-col h-full">
      {suggestion && <SuggestionCard suggestion={suggestion} onClose={() => setSuggestion(null)} />}
      <div className="flex-1 overflow-y-auto p-2">
        {messages.map((m, i) => (
          <div key={i} style={{ marginBottom: 18, textAlign: m.role === 'user' ? 'right' : 'left' }}>
            <div style={{ fontSize: 11, color: '#4c4c4c', marginBottom: 4 }}>
              {m.role === 'user' ? '我' : '助手'}
            </div>
            {m.role === 'user' ? (
              <div>
                <div className="bubble-user">{m.text}</div>
                {m.images && m.images.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
                    {m.images.map((url, idx) => (
                      <div key={url} style={{ position: 'relative' }}>
                        <img src={url} width={84} style={{ borderRadius: 8, objectFit: 'cover', height: 56 }} />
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
        {loading && <div style={{ color: '#4c4c4c', fontSize: 12, padding: 8 }}>加载会话中…</div>}
        {streaming && <div>{stage === 'parsing' ? '解析需求中…' : '生成中…'}</div>}
      </div>
      <div className="input-area">
        {imageIds.length > 0 && (
          <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
            {imageIds.map((img, idx) => (
              <div key={img.id} style={{ position: 'relative' }}>
                <img
                  src={`${API_BASE}/uploads/${img.id}`}
                  width={92}
                  height={62}
                  style={{ borderRadius: 8, objectFit: 'cover' }}
                />
                <PurposeTag
                  value={img.purpose}
                  onChange={(v) =>
                    setImageIds((arr) => arr.map((x, i) => (i === idx ? { ...x, purpose: v } : x)))
                  }
                />
                <span
                  className="thumb-remove"
                  onClick={() => setImageIds((arr) => arr.filter((_, i) => i !== idx))}
                >
                  ✕
                </span>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <Upload
            beforeUpload={(f) => {
              upload(f)
                .then((img) => setImageIds((v) => [...v, img]))
                .catch(() => {})
              return false
            }}
            showUploadList={false}
          >
            <Button>📎 图片</Button>
          </Upload>
          <Input.TextArea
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
            onPressEnter={(e) => {
              if (!e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
          <Button type="primary" loading={streaming} onClick={send}>
            发送
          </Button>
        </div>
        <div style={{ fontSize: 11, color: '#4c4c4c', marginTop: 6 }}>
          Enter 发送 · Shift+Enter 换行 · 每张图片可单独切换用途
        </div>
      </div>
    </div>
  )
}
