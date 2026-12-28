import { Button, message } from 'antd'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import ResultCard from './ResultCard'
import ImageStack, { type StagedImage } from './ImageStack'
import ConfigToolbar from './ConfigToolbar'
import { useChatStream, type UploadedImage } from '../hooks/useChatStream'
import { useConversationStore } from '../stores/conversationStore'
import { useConfigStore } from '../stores/configStore'
import { uploadImage, UploadError } from '../api/uploads'

const MAX_IMAGES = 3

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [staged, setStaged] = useState<StagedImage[]>([])
  const messages = useConversationStore((s) => s.messages)
  const loading = useConversationStore((s) => s.loading)
  const pendingDraftText = useConfigStore((s) => s.pendingDraftText)
  const takeDraftText = useConfigStore((s) => s.takeDraftText)
  const { streaming, stage, sendMessage, retry } = useChatStream(() =>
    message.success('提示词已生成'),
  )
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const uploadingRef = useRef(false)
  // 上传期间被用户删除的图的 objectUrl：这些图不再参与本次发送
  const removedUrlsRef = useRef<Set<string>>(new Set())

  // 模板/预设套用后，配置摘要填入输入框（保留现有行为）
  useEffect(() => {
    if (pendingDraftText === null) return
    setText((cur) => {
      const prefix = takeDraftText() ?? ''
      const stripped = cur.replace(/^按以下配置生成：.*?(?=（|$)/s, '').trimStart()
      return stripped ? `${prefix}\n${stripped}` : prefix
    })
  }, [pendingDraftText, takeDraftText])

  const addFiles = (files: File[]) => {
    const room = MAX_IMAGES - staged.length
    const accepted = files.slice(0, Math.max(room, 0))
    if (files.length > room) message.warning(`最多 ${MAX_IMAGES} 张图片`)
    if (accepted.length === 0) return
    setStaged((cur) => [
      ...cur,
      ...accepted.map((f) => ({ file: f, objectUrl: URL.createObjectURL(f), status: 'ready' as const })),
    ])
  }

  // 粘贴截图（前端暂存，不请求后端）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
      if (files.length > 0) addFiles(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // addFiles 闭包依赖 staged 计算 room，不加入依赖会读到过期 staged 导致超张数
  }, [addFiles])

  const removeStaged = (index: number) => {
    setStaged((cur) => {
      const url = cur[index]?.objectUrl
      if (url) removedUrlsRef.current.add(url)
      URL.revokeObjectURL(url)
      return cur.filter((_, i) => i !== index)
    })
  }

  const send = async () => {
    if (streaming || uploadingRef.current) return
    const usable = staged.filter((s) => s.status !== 'error')
    if (!text.trim() && usable.length === 0) return
    uploadingRef.current = true
    // 上传中状态反馈：把全部待传张置为 uploading
    setStaged((cur) => cur.map((s) => (s.status === 'error' ? s : { ...s, status: 'uploading' as const })))
    const uploaded: UploadedImage[] = []
    const failedUrls = new Set<string>()
    for (const s of usable) {
      // 上传等待期间被用户删除的图：跳过，不上传不计数
      if (removedUrlsRef.current.has(s.objectUrl)) continue
      try {
        uploaded.push(await uploadImage(s.file, 'analyze'))
      } catch (e) {
        if (e instanceof UploadError && e.kind === 'analysis') {
          try {
            uploaded.push(await uploadImage(s.file, 'reference')) // 降级：跳过分析拿 id
          } catch {
            failedUrls.add(s.objectUrl)
          }
        } else {
          failedUrls.add(s.objectUrl)
        }
      }
    }
    uploadingRef.current = false
    // 排除已移除（URL 已在 removeStaged 回收，不参与过滤/回收/计数）
    const removedUrls = removedUrlsRef.current
    removedUrlsRef.current = new Set()
    const uploadedUrls = new Set(
      usable.filter((s) => !failedUrls.has(s.objectUrl) && !removedUrls.has(s.objectUrl)).map((s) => s.objectUrl),
    )
    // 已上传的从暂存区移除（回收 URL），仅失败张保留并标红
    setStaged((cur) =>
      cur
        .filter((s) => !uploadedUrls.has(s.objectUrl))
        .map((s) => (failedUrls.has(s.objectUrl) ? { ...s, status: 'error' as const, errorMsg: '上传失败' } : s)),
    )
    for (const s of usable) {
      if (uploadedUrls.has(s.objectUrl)) URL.revokeObjectURL(s.objectUrl)
    }
    if (failedUrls.size > 0) {
      message.warning(`${failedUrls.size} 张图片上传失败，已跳过（可删除红框图后重试）`)
    }
    if (uploaded.length === 0 && usable.length > 0 && !text.trim()) return // 全失败且无文字
    await sendMessage(text, uploaded)
    setText('')
  }

  return (
    <div className="chat-area">
      <div className="chat-messages">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'assistant'}`}>
            <div className="who">{m.role === 'user' ? '我' : '助手'}</div>
            {m.role === 'user' ? (
              <div>
                <div className="bubble">{m.text}</div>
                {m.images && m.images.length > 0 && (
                  <div className="thumb-row">
                    {m.images.map((url) => (
                      <div key={url} className="thumb">
                        <img src={url} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8 }} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : m.role === 'error' ? (
              <div className="bubble-error">
                {m.text}
                <Button size="small" onClick={retry}>重试</Button>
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
        <div className="input-bar" style={{ display: 'flex', gap: 12, background: '#1e1e1e', border: '1px solid #333', borderRadius: 14, padding: 12 }}>
          <ImageStack
            images={staged}
            onAdd={addFiles}
            onRemove={removeStaged}
            onDeleteInPreview={removeStaged}
          />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="上传参考图、输入文字，描述你想生成的壁纸…（Ctrl+V 粘贴 / 拖拽）"
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text, #ddd)', resize: 'none', padding: '2px 0 10px' }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
                if (files.length > 0) {
                  e.preventDefault()
                  addFiles(files)
                }
              }}
              onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ConfigToolbar />
              <button
                type="button"
                className="btn-send"
                disabled={streaming || (!text.trim() && staged.every((s) => s.status !== 'ready'))}
                onClick={send}
                style={{ marginLeft: 'auto', borderRadius: '50%', width: 38, height: 38 }}
              >
                {streaming ? '…' : '➤'}
              </button>
            </div>
          </div>
        </div>
        <div className="input-hint">Enter 发送 · Shift+Enter 换行 · 图片发送时才上传（最多 3 张）</div>
      </div>
    </div>
  )
}
