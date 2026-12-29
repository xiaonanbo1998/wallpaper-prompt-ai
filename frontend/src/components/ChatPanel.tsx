import { CopyOutlined, EditOutlined, LoadingOutlined, ReloadOutlined, SendOutlined } from '@ant-design/icons'
import { message, Tooltip } from 'antd'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import ResultCard from './ResultCard'
import ImageStack, { type StagedImage } from './ImageStack'
import ConfigToolbar from './ConfigToolbar'
import { useChatStream, type ChatMessage, type UploadedImage } from '../hooks/useChatStream'
import { useConversationStore } from '../stores/conversationStore'
import { uploadImage, UploadError } from '../api/uploads'

const MAX_IMAGES = 3
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [staged, setStaged] = useState<StagedImage[]>([])
  const messages = useConversationStore((s) => s.messages)
  const loading = useConversationStore((s) => s.loading)
  const currentId = useConversationStore((s) => s.currentId)
  const { streaming, stage, sendMessage, retry } = useChatStream(() =>
    message.success('提示词已生成'),
  )
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const followRef = useRef(true)
  const [retryingIndex, setRetryingIndex] = useState<number | null>(null)
  const uploadingRef = useRef(false)
  // 上传期间被用户删除的图的 objectUrl：这些图不再参与本次发送
  const removedUrlsRef = useRef<Set<string>>(new Set())

  useLayoutEffect(() => {
    if (currentId !== null) followRef.current = true
  }, [currentId])

  const followLatest = useCallback(() => {
    const list = messagesRef.current
    if (list && followRef.current && list.scrollHeight > list.clientHeight) {
      list.scrollTo?.({ top: list.scrollHeight })
    }
  }, [])

  useLayoutEffect(() => {
    const list = messagesRef.current
    const composer = composerRef.current
    if (!list || !composer) return
    const reserveComposerSpace = () => {
      list.style.setProperty('--composer-height', `${composer.offsetHeight}px`)
      followLatest()
    }
    reserveComposerSpace()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reserveComposerSpace)
    observer.observe(composer)
    observer.observe(list)
    return () => observer.disconnect()
  }, [followLatest])

  useLayoutEffect(() => {
    followLatest()
  }, [messages, streaming, loading, followLatest])

  useEffect(() => {
    if (!streaming) setRetryingIndex(null)
  }, [streaming])

  const addFiles = useCallback((files: File[]) => {
    const allowed = files.filter((f) => ALLOWED_TYPES.includes(f.type))
    const rejected = files.length - allowed.length
    if (rejected > 0) message.warning(`${rejected} 个文件格式不支持（仅支持 PNG/JPG/WebP）`)
    setStaged((cur) => {
      const room = MAX_IMAGES - cur.length
      const accepted = allowed.slice(0, Math.max(room, 0))
      if (allowed.length > room) message.warning(`最多 ${MAX_IMAGES} 张图片`)
      if (accepted.length === 0) return cur
      return [
        ...cur,
        ...accepted.map((f) => ({ file: f, objectUrl: URL.createObjectURL(f), status: 'ready' as const })),
      ]
    })
  }, [])

  // 粘贴截图（前端暂存，不请求后端）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
      if (files.length > 0) addFiles(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addFiles])

  // 失败图单独重试：成功后缓存上传结果，send() 直接复用
  const retryStaged = async (index: number) => {
    const target = staged[index]
    if (!target || target.status === 'uploading') return
    setStaged((cur) => cur.map((s, i) => (i === index ? { ...s, status: 'uploading' as const } : s)))
    try {
      let result: UploadedImage
      try {
        result = await uploadImage(target.file, 'analyze')
      } catch (e) {
        if (e instanceof UploadError && e.kind === 'analysis') {
          result = await uploadImage(target.file, 'reference') // 降级：跳过分析拿 id
        } else {
          throw e
        }
      }
      setStaged((cur) => cur.map((s, i) => (i === index ? { ...s, status: 'ready' as const, uploaded: result } : s)))
    } catch (e) {
      const detail = e instanceof UploadError ? e.message : '上传失败'
      setStaged((cur) => cur.map((s, i) => (i === index ? { ...s, status: 'error' as const, errorMsg: detail } : s)))
      message.error(`重试失败：${detail}`)
    }
  }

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
    const usable = staged.filter((s) => s.status !== 'error' || s.uploaded)
    if (!text.trim() && usable.length === 0) return
    const convIdAtStart = useConversationStore.getState().currentId
    uploadingRef.current = true
    // 上传中状态反馈：非 error（且未预上传）的置为 uploading
    setStaged((cur) => cur.map((s) => (s.status === 'error' || s.uploaded ? s : { ...s, status: 'uploading' as const })))
    const uploaded: UploadedImage[] = []
    const failedUrls = new Set<string>()
    for (const s of usable) {
      // 单独重试已成功过的：直接复用缓存结果
      if (s.uploaded) {
        uploaded.push(s.uploaded)
        continue
      }
      // 上传等待期间被用户删除的图：跳过，不上传不计数
      if (removedUrlsRef.current.has(s.objectUrl)) continue
      try {
        const r = await uploadImage(s.file, 'analyze')
        // 等待期间被删除：结果丢弃（后端字节由 TTL 清理兜底）
        if (!removedUrlsRef.current.has(s.objectUrl)) uploaded.push(r)
      } catch (e) {
        if (removedUrlsRef.current.has(s.objectUrl)) continue
        if (e instanceof UploadError && e.kind === 'analysis') {
          try {
            const r = await uploadImage(s.file, 'reference') // 降级：跳过分析拿 id
            if (!removedUrlsRef.current.has(s.objectUrl)) uploaded.push(r)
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
      message.warning(`${failedUrls.size} 张图片上传失败，可点击红框上的 ↻ 单独重试`)
    }
    if (uploaded.length === 0 && usable.length > 0 && !text.trim()) return // 全失败且无文字
    // 上传等待期间切换了会话：取消发送，避免把旧会话内容发进新会话
    if (useConversationStore.getState().currentId !== convIdAtStart) {
      message.warning('已切换会话，本次发送已取消')
      return
    }
    followRef.current = true
    await sendMessage(text, uploaded)
    setText('')
  }

  const copyUserMessage = (m: ChatMessage) => {
    navigator.clipboard
      .writeText(m.text)
      .then(() => message.success('已复制'))
      .catch(() => message.error('复制失败'))
  }

  const startEditUserMessage = (m: ChatMessage) => {
    // DeepSeek 式编辑：原文回填输入框并聚焦
    setText(m.text)
    inputRef.current?.focus()
  }

  return (
    <div className="chat-area">
      <div className="chat-messages" ref={messagesRef} onScroll={(e) => {
        const list = e.currentTarget
        followRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 64
      }}>
        <div className="chat-transcript">
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'assistant'}`}>
              <div className="who">{m.role === 'user' ? '我' : '助手'}</div>
              {m.role === 'user' ? (
                <div className="user-msg-wrap">
                  <div className="bubble">{m.text}</div>
                  {m.tags && m.tags.length > 0 && (
                    <div className="rc-tags" style={{ justifyContent: 'flex-end', paddingTop: 6 }}>
                      {m.tags.map((t) => (
                        <span key={t.key} className="tag">
                          {t.label}
                        </span>
                      ))}
                    </div>
                  )}
                  {m.images && m.images.length > 0 && (
                    <div className="thumb-row">
                      {m.images.map((url) => (
                        <div key={url} className="thumb">
                          <img src={url} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8 }} />
                        </div>
                      ))}
                    </div>
                  )}
                  {/* DeepSeek 式 hover 操作：复制/编辑，出现在气泡下方；Tooltip 即时提示（bug 反馈 5） */}
                  <div className="user-msg-actions">
                    <Tooltip title="复制" trigger={['hover', 'focus']}>
                      <button type="button" className="message-action" aria-label="复制" onClick={() => copyUserMessage(m)}>
                        <CopyOutlined />
                      </button>
                    </Tooltip>
                    <Tooltip title="编辑" trigger={['hover', 'focus']}>
                      <button type="button" className="message-action" aria-label="编辑" onClick={() => startEditUserMessage(m)}>
                        <EditOutlined />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              ) : m.role === 'error' ? (
                <div className="error-msg-wrap">
                  <div className="bubble-error">{m.text}</div>
                  {/* 重试按钮放在气泡外的底部（DeepSeek 风格）；空闲态用刷新图标，
                      不再用 LoadingOutlined——失败未重试时看着像仍在加载（bug 反馈 1）；
                      刷新后 lastInput 为空，用错误气泡前一条 user 消息重建重试输入 */}
                  <Tooltip title="重试" trigger={['hover', 'focus']}>
                    <button
                      type="button"
                      className="message-action retry-below"
                      aria-label="重试"
                      onClick={() => {
                        setRetryingIndex(i)
                        followRef.current = true
                        // 从错误气泡前一条 user 消息重建重试输入（图片 id 从 /api/uploads/{id} URL 还原）
                        const prevUser = [...messages.slice(0, i)].reverse().find((x) => x.role === 'user')
                        retry(prevUser
                          ? {
                              text: prevUser.text,
                              images: (prevUser.images ?? []).map((url) => ({
                                id: url.split('/').pop() ?? '',
                                description: '',
                              })),
                            }
                          : undefined)
                      }}
                      disabled={streaming}
                    >
                      <ReloadOutlined spin={streaming && retryingIndex === i} />
                    </button>
                  </Tooltip>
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
      </div>
      <div className="input-area" ref={composerRef}>
        <div className="input-bar">
          <ImageStack
            images={staged}
            onAdd={addFiles}
            onRemove={removeStaged}
            onRetry={retryStaged}
            onDeleteInPreview={removeStaged}
          />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="上传参考图、输入文字，描述你想生成的壁纸…（Ctrl+V 粘贴 / 拖拽）"
              className="composer-text"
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
                aria-label="发送"
                disabled={streaming || (!text.trim() && staged.every((s) => s.status !== 'ready'))}
                onClick={send}
                style={{ marginLeft: 'auto', borderRadius: '50%', width: 40, height: 40 }}
              >
                {streaming ? <LoadingOutlined /> : <SendOutlined />}
              </button>
            </div>
          </div>
        </div>
        <div className="input-hint">Enter 发送 · Shift+Enter 换行 · 图片发送时才上传（最多 3 张）</div>
      </div>
    </div>
  )
}
