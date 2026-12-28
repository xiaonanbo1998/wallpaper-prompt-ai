import { DeleteOutlined, PlusOutlined, RedoOutlined } from '@ant-design/icons'
import { Image } from 'antd'
import { useRef, useState } from 'react'
import type { UploadedImage } from '../api/uploads'

export interface StagedImage {
  file: File
  objectUrl: string
  status: 'ready' | 'uploading' | 'error'
  errorMsg?: string
  /** 单独重试成功后缓存的上传结果：send() 直接复用，不再重复上传 */
  uploaded?: UploadedImage
}

const MAX_IMAGES = 3

export default function ImageStack({ images, onAdd, onRemove, onRetry, onDeleteInPreview, disabled }: {
  images: StagedImage[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
  onRetry: (index: number) => void
  onDeleteInPreview: (index: number) => void
  disabled?: boolean
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [previewIndex, setPreviewIndex] = useState(-1)
  const canAdd = images.length < MAX_IMAGES && !disabled

  const pickFiles = (list: FileList | null) => {
    if (!list) return
    const files = Array.from(list).filter((f) => f.type.startsWith('image/'))
    const room = MAX_IMAGES - images.length
    if (files.length > room) {
      // 超出部分静默截断；父组件在完全放不下时也可提示
      files.length = Math.max(room, 0)
    }
    if (files.length > 0) onAdd(files)
  }

  return (
    <div className="img-stack">
      {images.map((img, i) => {
        const depth = images.length - 1 - i // 0=最上层
        return (
          <div
            key={img.objectUrl}
            className="img-photo"
            style={{
              left: depth * 22,
              top: -depth * 4,
              zIndex: images.length - depth,
              transform: depth > 0 ? `rotate(${depth * 4}deg)` : undefined,
              filter: depth > 0 ? 'brightness(.85)' : undefined,
              opacity: img.status === 'error' ? 0.45 : 1,
              outline: img.status === 'error' ? '2px solid var(--danger)' : undefined,
            }}
            title={img.errorMsg}
            onClick={() => setPreviewIndex(i)}
          >
            <img src={img.objectUrl} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6, pointerEvents: 'none' }} />
            <span
              className="img-x"
              onClick={(e) => {
                e.stopPropagation()
                onRemove(i)
              }}
            >
              ✕
            </span>
            {img.status === 'error' && (
              <span
                className="img-retry"
                title={img.errorMsg ?? '重试上传'}
                onClick={(e) => {
                  e.stopPropagation()
                  onRetry(i)
                }}
              >
                <RedoOutlined />
              </span>
            )}
          </div>
        )
      })}
      {images.length > 0 && (
        <span className="img-count">
          {images.length}/{MAX_IMAGES}
        </span>
      )}
      {canAdd && (
        <div className="img-add" style={{ position: 'absolute', right: 0, bottom: 0, zIndex: 10 }} onClick={() => fileRef.current?.click()}>
          <PlusOutlined />
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        onChange={(e) => {
          pickFiles(e.target.files)
          e.target.value = ''
        }}
      />
      {/* 空态：整格即上传入口 */}
      {images.length === 0 && !disabled && (
        <div className="img-empty" onClick={() => fileRef.current?.click()}>
          <PlusOutlined />
        </div>
      )}
      {/* 预览：隐藏 Image + PreviewGroup，受控 visible/current */}
      <Image.PreviewGroup
        preview={{
          visible: previewIndex >= 0,
          current: Math.max(previewIndex, 0),
          onVisibleChange: (v: boolean) => {
            if (!v) setPreviewIndex(-1)
          },
          onChange: (cur: number) => setPreviewIndex(cur),
          toolbarRender: (originalNode: React.ReactElement, info: { current: number }) => (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', color: '#fff' }}>
              {originalNode}
              <DeleteOutlined
                onClick={() => {
                  onDeleteInPreview(info.current)
                  const remaining = images.length - 1
                  setPreviewIndex(remaining <= 0 ? -1 : Math.min(info.current, remaining - 1))
                }}
                style={{ cursor: 'pointer' }}
              />
            </div>
          ),
        }}
      >
        {images.map((img) => (
          <Image key={img.objectUrl} src={img.objectUrl} style={{ display: 'none' }} />
        ))}
      </Image.PreviewGroup>
    </div>
  )
}
