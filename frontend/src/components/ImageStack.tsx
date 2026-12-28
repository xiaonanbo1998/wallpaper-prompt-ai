import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Image } from 'antd'
import { useRef, useState } from 'react'

export interface StagedImage {
  file: File
  objectUrl: string
  status: 'ready' | 'uploading' | 'error'
  errorMsg?: string
}

const MAX_IMAGES = 3

export default function ImageStack({ images, onAdd, onRemove, onDeleteInPreview, disabled }: {
  images: StagedImage[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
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
    <div className="jm-stack" style={{ position: 'relative', width: 120, minHeight: 104, flexShrink: 0 }}>
      {images.map((img, i) => {
        const depth = images.length - 1 - i // 0=最上层
        return (
          <div
            key={img.objectUrl}
            className="jm-photo"
            style={{
              left: depth * 22,
              top: -depth * 4,
              zIndex: images.length - depth,
              transform: depth > 0 ? `rotate(${depth * 4}deg)` : undefined,
              filter: depth > 0 ? 'brightness(.8)' : undefined,
              opacity: img.status === 'error' ? 0.45 : 1,
              outline: img.status === 'error' ? '2px solid #e5484d' : undefined,
            }}
            title={img.errorMsg}
            onClick={() => setPreviewIndex(i)}
          >
            <img src={img.objectUrl} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 6, pointerEvents: 'none' }} />
            <span
              className="jm-x"
              style={{ position: 'absolute', top: 3, right: 3, width: 17, height: 17, background: '#000c', borderRadius: '50%', textAlign: 'center', lineHeight: '16px', fontSize: 10, color: '#fff' }}
              onClick={(e) => {
                e.stopPropagation()
                onRemove(i)
              }}
            >
              ✕
            </span>
          </div>
        )
      })}
      {images.length > 0 && (
        <span style={{ position: 'absolute', right: -6, top: -8, zIndex: 10, background: '#3a7bd5', color: '#fff', borderRadius: 10, fontSize: 10, padding: '1px 6px' }}>
          {images.length}/{MAX_IMAGES}
        </span>
      )}
      {canAdd && (
        <div
          className="jm-add"
          style={{ position: 'absolute', right: 0, bottom: 0, zIndex: 10, width: 30, height: 30, border: '1px dashed #555', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', background: '#1a1a1a', cursor: 'pointer' }}
          onClick={() => fileRef.current?.click()}
        >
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
        <div
          style={{ width: 96, minHeight: 104, border: '1px dashed #444', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', fontSize: 22, cursor: 'pointer' }}
          onClick={() => fileRef.current?.click()}
        >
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
