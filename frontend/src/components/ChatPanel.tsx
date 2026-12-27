import { Button, Image, Input, Upload, message } from 'antd'
import { useEffect, useState } from 'react'
import { useChatStream } from '../hooks/useChatStream'
import type { ImageConfig } from '../stores/configStore'
import SuggestionCard from './SuggestionCard'

const API_BASE = '/api'

export interface UploadedImage {
  id: string
  description: string
}

export default function ChatPanel() {
  const [text, setText] = useState('')
  const [imageIds, setImageIds] = useState<UploadedImage[]>([])
  const [suggestion, setSuggestion] = useState<Partial<ImageConfig> | null>(null)
  const { messages, streaming, stage, sendMessage, retry } = useChatStream(() =>
    message.success('提示词已生成'),
  )

  const upload = async (file: File): Promise<UploadedImage> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('purpose', 'analyze')
    const resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
    if (!resp.ok) {
      const detail = (await resp.json().catch(() => null))?.detail
      message.error(detail ?? '上传失败')
      throw new Error(detail ?? '上传失败')
    }
    const body = await resp.json()
    if (body.analysis?.suggested_config) setSuggestion(body.analysis.suggested_config)
    return { id: body.image_id as string, description: (body.analysis?.description as string) ?? '' }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          <div key={i} className={m.role === 'user' ? 'text-right' : 'text-left'}>
            {m.images?.map((url) => <Image key={url} src={url} width={120} />)}
            <div
              className={`inline-block m-1 p-2 rounded ${
                m.role === 'error' ? 'bg-red-100' : 'bg-gray-100'
              }`}
            >
              {m.text}
              {m.role === 'error' && <Button size="small" onClick={retry}>重试</Button>}
            </div>
          </div>
        ))}
        {streaming && <div>{stage === 'parsing' ? '解析需求中…' : '生成中…'}</div>}
      </div>
      <div className="flex gap-2 p-2">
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
    </div>
  )
}
