# 输入栏即梦式重设计实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 聊天输入框重做为即梦式紧凑输入栏：左图右文、图片前端暂存发送时统一上传分析、配置全部收进工具条 chips + 悬浮框、删除用途标签与建议卡。

**Architecture:** 三栏 → 两栏（会话栏 + 聊天区）；新增 ImageStack（堆叠缩略图 + AntD PreviewGroup 预览）与 ConfigToolbar（chips + Popover）；ChatPanel.send 时序改为「暂存图片逐张上传 → 降级重传 → POST /api/chat」；后端仅扩展比例枚举。

**Tech Stack:** 现有 React 18 + AntD 5.29 + Zustand / FastAPI。**Spec:** `docs/superpowers/specs/2026-12-28-input-bar-redesign-design.md`

## Global Constraints

- 图片最多 **3 张**；选图时**不发任何网络请求**（File + objectURL 前端暂存）；发送时逐张 POST /api/uploads
- 上传降级链：analyze 失败（503）→ 重试 1 次 → 改 purpose=reference 重传（跳过分析拿 id）；422/网络失败 → 该张标红可移除，其余照发
- 比例枚举扩展为 8 项：1:1 / 3:4 / 16:9 / 4:3 / 9:16 / 2:3 / 3:2 / 21:9；分辨率分段 1080p/2K/4K；**无 W/H 尺寸栏**
- 删除 `PurposeTag.tsx`、`SuggestionCard.tsx` 及全部用途选择逻辑；历史已存 purposes 字段保留不渲染
- 配置读写走 `configStore.setField` + `queueDraftText()`（与现行为一致）
- 测试中不真实调 API；前端验证 = `npm run build` 通过；不启动 dev server
- uv 全路径：`C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe`；PyPI 镜像 `UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple`
- 提交信息中文，末尾 `Co-Authored-By: Claude Code <noreply@anthropic.com>`

---

### Task 1: 后端 ALLOWED_RATIOS 扩展

**Files:**
- Modify: `backend/app/schemas/image_config.py`
- Test: `backend/tests/test_schemas.py`

**Interfaces:**
- Produces: `ALLOWED_RATIOS = {"16:9","9:16","1:1","4:3","21:9","3:4","2:3","3:2"}`（8 项）

- [ ] **Step 1: 写失败测试**

追加到 `backend/tests/test_schemas.py`：

```python
def test_new_ratios_accepted():
    for r in ("3:4", "2:3", "3:2"):
        assert ImageConfig(aspect_ratio=r).aspect_ratio == r
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/test_schemas.py -v`
Expected: FAIL（ValidationError）。

- [ ] **Step 3: 实现**

`backend/app/schemas/image_config.py` 修改：

```python
ALLOWED_RATIOS = {"16:9", "9:16", "1:1", "4:3", "21:9", "3:4", "2:3", "3:2"}
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v`
Expected: 全部 passed（74 + 1）。

- [ ] **Step 5: Commit**

```bash
git add backend/app/schemas/image_config.py backend/tests/test_schemas.py
git commit -m "feat: 比例枚举扩展 3:4/2:3/3:2

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 前端上传 API 封装（发送时序用）

**Files:**
- Create: `frontend/src/api/uploads.ts`

**Interfaces:**
- Produces:
  - `export type UploadErrorKind = 'invalid' | 'analysis' | 'network'`
  - `export class UploadError extends Error { kind: UploadErrorKind }`
  - `export interface UploadedResult { id: string; description: string }`
  - `export async function uploadImage(file: File, purpose: 'analyze' | 'reference'): Promise<UploadedResult>`——非 200 抛 UploadError：HTTP 503 → kind='analysis'；422 → 'invalid'；其他 → 'network'

- [ ] **Step 1: 实现**

`frontend/src/api/uploads.ts`：

```ts
const API_BASE = '/api'

export type UploadErrorKind = 'invalid' | 'analysis' | 'network'

export class UploadError extends Error {
  kind: UploadErrorKind
  constructor(kind: UploadErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export interface UploadedResult {
  id: string
  description: string
}

export async function uploadImage(
  file: File,
  purpose: 'analyze' | 'reference',
): Promise<UploadedResult> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('purpose', purpose)
  let resp: Response
  try {
    resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
  } catch {
    throw new UploadError('network', '网络错误，上传失败')
  }
  if (!resp.ok) {
    const detail = (await resp.json().catch(() => null))?.detail as string | undefined
    const kind: UploadErrorKind =
      resp.status === 503 ? 'analysis' : resp.status === 422 ? 'invalid' : 'network'
    throw new UploadError(kind, detail ?? `上传失败 (${resp.status})`)
  }
  const body = await resp.json()
  return {
    id: body.image_id as string,
    description: (body.analysis?.description as string) ?? '',
  }
}
```

- [ ] **Step 2: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功（新文件未被引用也参与 tsc 编译）。

- [ ] **Step 3: Commit**

```bash
git add frontend/src/api/uploads.ts
git commit -m "feat: uploads API 封装（错误分类支持降级重传）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: ImageStack 堆叠缩略图组件

**Files:**
- Create: `frontend/src/components/ImageStack.tsx`

**Interfaces:**
- Consumes: AntD `Image`（PreviewGroup + `preview.toolbarRender`，AntD ≥5.7，项目 5.29）
- Produces:
  - `export interface StagedImage { file: File; objectUrl: string; status: 'ready' | 'uploading' | 'error'; errorMsg?: string }`（定义在本文件，ChatPanel 使用）
  - `export default function ImageStack({ images, onAdd, onRemove, onDeleteInPreview, disabled }: { images: StagedImage[]; onAdd: (files: File[]) => void; onRemove: (index: number) => void; onDeleteInPreview: (index: number) => void; disabled?: boolean })`——堆叠展示 + ✕ 删除 + 点击预览（‹› 切换 / ＋－ 缩放 / 🗑 删除）＋ 隐藏的 input[type=file] 供 ＋ 与整格点击上传

- [ ] **Step 1: 实现**

`frontend/src/components/ImageStack.tsx`：

```tsx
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
      {images.length === 0 && (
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
          toolbarRender: (originalNode: React.ReactNode, info: { current: number }) => (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', color: '#fff' }}>
              {originalNode}
              <DeleteOutlined
                onClick={() => {
                  onDeleteInPreview(info.current)
                  if (images.length <= 1) setPreviewIndex(-1)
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
```

实现说明：缩放用 AntD 预览自带的工具条（`originalNode` 保留 ＋/－/还原），仅追加删除按钮；`ZoomIn/ZoomOut/CloseOutlined` 导入若未使用则移除。空态虚线格与「＋」都走同一个隐藏 file input。

- [ ] **Step 2: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功。

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/ImageStack.tsx
git commit -m "feat: ImageStack 堆叠缩略图与预览（切换/缩放/删除）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: ConfigToolbar 配置工具条

**Files:**
- Create: `frontend/src/components/ConfigToolbar.tsx`
- Modify: `frontend/src/components/PresetCards.tsx`（导出可复用的卡片列表渲染，供 Popover 使用；原有页面挂载点将被 Task 5 移除）

**Interfaces:**
- Consumes: `useConfigStore`（config/setField/queueDraftText/targetModel/setTargetModel/applySuggestion）；`../api/library` 的 `listPresets/listTemplates/saveTemplate/deleteTemplate`（签名见现有 `frontend/src/api/library.ts`）
- Produces: `export default function ConfigToolbar({ compact }: { compact?: boolean })`——chips 行：比例·分辨率 / 风格 / 色调 / 质感 / 预设 / 目标模型；配置变更 = `setField(k, v)` + `queueDraftText()`

- [ ] **Step 1: 实现 ConfigToolbar**

`frontend/src/components/ConfigToolbar.tsx`：

```tsx
import { Popover, Segmented, AutoComplete, Tag, message, Button } from 'antd'
import { useState } from 'react'
import { useConfigStore } from '../stores/configStore'

export const RATIOS_8 = ['1:1', '3:4', '16:9', '4:3', '9:16', '2:3', '3:2', '21:9']
const RESOLUTIONS = ['1080p', '2K', '4K']
const STYLES = ['写实摄影', '赛博朋克', '吉卜力', '极简', '油画', '国风']
const TONES = ['冷色', '暖色', '黑白', '高饱和', '低饱和', '霓虹']
const TEXTURES = ['写实', '油画', '水彩', '3D渲染', '胶片颗粒', '磨砂']

const RATIO_SHAPES: Record<string, [number, number]> = {
  '1:1': [14, 14], '3:4': [12, 15], '16:9': [16, 9], '4:3': [15, 11],
  '9:16': [10, 16], '2:3': [11, 15], '3:2': [15, 10], '21:9': [17, 8],
}

const TARGET_MODELS: { value: 'gpt' | 'kling' | 'jimeng'; label: string }[] = [
  { value: 'gpt', label: 'GPT系' },
  { value: 'kling', label: '可灵' },
  { value: 'jimeng', label: '即梦' },
]

function Chip({ label, value, dim, children }: {
  label: string; value?: string; dim?: boolean; children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover content={children} trigger="click" open={open} onOpenChange={setOpen}
      arrow={false} overlayInnerStyle={{ background: '#232323', border: '1px solid #3a3a3a' }}>
      <span className="jm-chip" style={{ cursor: 'pointer' }}>
        {dim && !value ? <span style={{ color: '#888' }}>{label} ▾</span>
          : <>{label} {value && <span style={{ color: '#fff' }}>{value}</span>} ▾</>}
      </span>
    </Popover>
  )
}

function RatioResolutionPopover() {
  const { config, setField, queueDraftText } = useConfigStore()
  const set = (k: 'aspect_ratio' | 'resolution', v: string) => { setField(k, v); queueDraftText() }
  return (
    <div style={{ width: 300 }}>
      <div className="jm-label">画幅比例</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
        {RATIOS_8.map((r) => {
          const [w, h] = RATIO_SHAPES[r]
          return (
            <div key={r} onClick={() => set('aspect_ratio', r)}
              style={{ padding: '7px 2px', borderRadius: 8, textAlign: 'center', fontSize: 11, cursor: 'pointer',
                background: config.aspect_ratio === r ? '#2c4a6e' : '#2a2a2a',
                color: config.aspect_ratio === r ? '#fff' : '#bbb',
                border: config.aspect_ratio === r ? '1px solid #4a7ab5' : '1px solid transparent' }}>
              <span style={{ display: 'inline-block', width: w, height: h, border: '1.5px solid currentColor', borderRadius: 2, marginBottom: 3 }} />
              <br />{r}
            </div>
          )
        })}
      </div>
      <div className="jm-label" style={{ marginTop: 12 }}>分辨率</div>
      <Segmented block value={config.resolution}
        onChange={(v) => set('resolution', v as string)}
        options={RESOLUTIONS} />
    </div>
  )
}

function TextPopover({ field, label, options }: {
  field: 'style' | 'color_tone' | 'texture'; label: string; options: string[]
}) {
  const { config, setField, queueDraftText } = useConfigStore()
  return (
    <div style={{ width: 220 }}>
      <AutoComplete value={config[field]} style={{ width: '100%' }}
        placeholder={`${label}，选择或输入`}
        onChange={(v) => { setField(field, v); queueDraftText() }}
        options={options.map((s) => ({ value: s }))} />
    </div>
  )
}

export default function ConfigToolbar() {
  const { config, targetModel, setTargetModel, applySuggestion } = useConfigStore()
  const [presetOpen, setPresetOpen] = useState(false)

  const apply = (p: { name: string; aspect_ratio: string; resolution: string; style: string; color_tone: string; texture: string; extra: string; target_model: string }) => {
    applySuggestion({ aspect_ratio: p.aspect_ratio, resolution: p.resolution,
      style: p.style, color_tone: p.color_tone, texture: p.texture, extra: p.extra })
    if (['gpt', 'kling', 'jimeng'].includes(p.target_model)) setTargetModel(p.target_model as 'gpt' | 'kling' | 'jimeng')
    message.success(`已应用预设：${p.name}`)
    setPresetOpen(false)
  }

  return (
    <div className="jm-toolbar" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Chip label="🖼 比例·分辨率" value={`${config.aspect_ratio} · ${config.resolution}`}>
        <RatioResolutionPopover />
      </Chip>
      <Chip label="风格" value={config.style}><TextPopover field="style" label="风格" options={STYLES} /></Chip>
      <Chip label="色调" value={config.color_tone}><TextPopover field="color_tone" label="色调" options={TONES} /></Chip>
      <Chip label="质感" value={config.texture}><TextPopover field="texture" label="质感" options={TEXTURES} /></Chip>
      <Chip label="⭐ 预设" value="">
        <div style={{ width: 300, maxHeight: 320, overflowY: 'auto' }}>
          <PresetList onApply={apply} />
        </div>
      </Chip>
      <Chip label="目标模型" value={TARGET_MODELS.find((t) => t.value === targetModel)?.label}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {TARGET_MODELS.map((t) => (
            <Button key={t.value} size="small" type={targetModel === t.value ? 'primary' : 'default'}
              onClick={() => setTargetModel(t.value)}>{t.label}</Button>
          ))}
        </div>
      </Chip>
    </div>
  )
}
```

- [ ] **Step 2: PresetList（预设/模板卡片流）**

在同一文件追加（复用 `frontend/src/api/library.ts` 的现有函数；若 `frontend/src/components/PresetCards.tsx` 中的套用逻辑与此处不同，以其为准并入）：

```tsx
import { listPresets, listTemplates, saveTemplate, deleteTemplate } from '../api/library'
import type { PresetDTO } from '../types'
import { useEffect } from 'react'
import { useConfigStore as _cs } from '../stores/configStore' // 已在顶部导入 useConfigStore 时省略

function PresetList({ onApply }: { onApply: (p: PresetDTO) => void }) {
  const { config, targetModel } = useConfigStore()
  const [presets, setPresets] = useState<PresetDTO[]>([])
  const [templates, setTemplates] = useState<PresetDTO[]>([])

  useEffect(() => {
    listPresets().then(setPresets)
    listTemplates().then(setTemplates)
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Button size="small" onClick={async () => {
        await saveTemplate({ name: `我的模板-${Date.now()}`, ...config, target_model: targetModel, remark: '' } as PresetDTO)
        setTemplates(await listTemplates())
        message.success('已保存当前配置为模板')
      }}>💾 存当前配置为模板</Button>
      {presets.map((p) => (
        <div key={p.name} onClick={() => onApply(p)}
          style={{ padding: '6px 10px', borderRadius: 8, background: '#2a2a2a', cursor: 'pointer', fontSize: 12 }}>
          <b>{p.name}</b> <Tag style={{ marginInlineEnd: 0 }}>{p.target_model}</Tag>
          <div style={{ color: '#999' }}>{p.remark}</div>
        </div>
      ))}
      {templates.map((p) => (
        <div key={`t-${p.id ?? p.name}`} onClick={() => onApply(p)}
          style={{ padding: '6px 10px', borderRadius: 8, background: '#243a52', cursor: 'pointer', fontSize: 12, position: 'relative' }}>
          <b>{p.name}</b> <Tag style={{ marginInlineEnd: 0 }}>我的</Tag>
          <span style={{ position: 'absolute', right: 8, top: 6, color: '#c66', fontSize: 11 }}
            onClick={async (e) => {
              e.stopPropagation()
              if (p.id != null) { await deleteTemplate(p.id); setTemplates(await listTemplates()) }
            }}>删除</span>
        </div>
      ))}
    </div>
  )
}
```

同时修改 `frontend/src/components/PresetCards.tsx`：将其顶部原有的 `listPresets/listTemplates` 相关导入与渲染抽出后，**该文件整体删除**（其唯一挂载点在 App.tsx 右栏，Task 5 会移除）。若 Task 5 前需要保持构建，可先保留文件，Task 5 一并删除。

- [ ] **Step 3: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功（ConfigToolbar 尚未被引用也参与编译）。

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ConfigToolbar.tsx frontend/src/components/PresetCards.tsx
git commit -m "feat: ConfigToolbar 配置工具条（悬浮框 + 预设卡片流）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: ChatPanel 重构 + 两栏布局 + 删旧组件

**Files:**
- Modify: `frontend/src/components/ChatPanel.tsx`（全文重写）、`frontend/src/hooks/useChatStream.ts`（去 purposes）、`frontend/src/App.tsx`（两栏）
- Delete: `frontend/src/components/PurposeTag.tsx`, `frontend/src/components/SuggestionCard.tsx`, `frontend/src/components/ParamPanel.tsx`, `frontend/src/components/PresetCards.tsx`

**Interfaces:**
- Consumes: `ImageStack` + `StagedImage`（Task 3）、`ConfigToolbar`（Task 4）、`uploadImage/UploadError`（Task 2）、`useChatStream.sendMessage(text, images: UploadedImage[])`（签名不变）、`configStore.queueDraftText/takeDraftText`（不变）
- Produces: 新输入栏（左图右文 + 工具条）；`send()` 时序：暂存上传 → 降级 → chat

- [ ] **Step 1: useChatStream 去 purposes**

`frontend/src/hooks/useChatStream.ts` 修改三处：

```ts
// 1) 删除 import： import type { ImagePurpose } from '../components/PurposeTag'
// 2) UploadedImage 接口去掉 purpose 字段：
export interface UploadedImage {
  id: string
  description: string
}
// 3) buildBody 删除一行： image_purposes: images.map((i) => i.purpose),
// 4) append 用户消息时删除 purposes 字段：
append({
  role: 'user',
  text,
  images: images.map((i) => `${API_BASE}/uploads/${i.id}`),
})
```

（`ChatMessage.purposes?: string[]` 类型保留——服务端历史回放仍带此字段，仅不渲染。）

- [ ] **Step 2: ChatPanel 全文重写**

`frontend/src/components/ChatPanel.tsx`：

```tsx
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

  // 模板/预设套用后，配置摘要填入输入框（保留现有行为）
  useEffect(() => {
    if (pendingDraftText === null) return
    setText((cur) => {
      const prefix = takeDraftText() ?? ''
      const stripped = cur.replace(/^按以下配置生成：.*?(?=（|$)/s, '').trimStart()
      return stripped ? `${prefix}\n${stripped}` : prefix
    })
    inputRef.current?.focus()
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
  }, [])

  const removeStaged = (index: number) => {
    setStaged((cur) => {
      URL.revokeObjectURL(cur[index].objectUrl)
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
    let failed = 0
    for (const s of usable) {
      try {
        uploaded.push(await uploadImage(s.file, 'analyze'))
      } catch (e) {
        if (e instanceof UploadError && e.kind === 'analysis') {
          try {
            uploaded.push(await uploadImage(s.file, 'reference')) // 降级：跳过分析拿 id
          } catch {
            failed++
          }
        } else {
          failed++
        }
      }
    }
    uploadingRef.current = false
    if (failed > 0) {
      message.warning(`${failed} 张图片上传失败，已跳过（可删除红框图后重试）`)
      setStaged((cur) => cur.map((s) => (s.status === 'uploading' ? { ...s, status: 'error', errorMsg: '上传失败' } : s)))
    } else {
      setStaged((cur) => { cur.forEach((s) => URL.revokeObjectURL(s.objectUrl)); return [] })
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
```

- [ ] **Step 3: App.tsx 两栏**

`frontend/src/App.tsx` 修改：

```tsx
// 1) 删除导入： ParamPanel, PresetCards, TARGET_MODELS 常量, antd 的 Select（若仅用于 targetModel）
// 2) Header 中删除 targetModel 的 <Select .../>（保留 llmName 选择与 ⚙ 按钮）
// 3) app-layout 内删除整个右栏：
//    <div id="param-sidebar" ...>...</div>
```

最终 `app-layout` 只含 `#conversation-sidebar` 与 `#chat-panel` 两个子元素。

- [ ] **Step 4: 删除旧文件**

```bash
git rm frontend/src/components/PurposeTag.tsx frontend/src/components/SuggestionCard.tsx frontend/src/components/ParamPanel.tsx frontend/src/components/PresetCards.tsx
```

检查残留引用：`grep -rn "PurposeTag\|SuggestionCard\|ParamPanel\|PresetCards" frontend/src` 必须无结果（ConfigToolbar/ChatPanel 均为新实现）。

- [ ] **Step 5: 验证**

Run: `cd frontend && npm run build`
Expected: 构建成功，无 TS 错误（含未使用导入报错）。

Run: `cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -q`
Expected: 75 passed。

- [ ] **Step 6: Commit**

```bash
git add -A frontend/src
git commit -m "feat: 即梦式输入栏（左图右文/堆叠缩略图/工具条配置/发送时统一上传）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: 全量验证与手动验收

- [ ] **Step 1: 自动验证**

```bash
cd backend && C:/Users/Hank/AppData/Roaming/Python/Python313/Scripts/uv.exe run pytest tests/ -v
cd ../frontend && npm run build
```

Expected: 后端全 passed；前端构建成功。

- [ ] **Step 2: 手动验收清单（启动 start.bat 后）**

- 布局为两栏；右栏消失；顶栏只剩 LLM 选择与 ⚙
- 输入框左图右文；无图时左侧虚线 ＋ 格
- 选/粘贴/拖拽图片 → 缩略图堆叠出现，**DevTools Network 无 uploads 请求**
- ✕ 删除、＋ 追加、3 张封顶（第 4 张被拒并提示）
- 点击缩略图 → 预览：‹› 切换、＋－ 缩放、🗑 删除（最后一张删除后预览关闭）
- 点击比例·分辨率 chip → 悬浮框：8 项比例网格 + 分辨率分段，选择后 chip 文案更新
- 风格/色调/质感 chip 可输入可点选；预设 chip 弹卡片流，套用后各 chip 值更新并填入配置摘要
- 发送：图片+文字+配置 → 流式提示词；历史回放正常（无用途标签）
- 断网后发送 → 失败图红框、提示跳过、文字部分正常生成

- [ ] **Step 3: Commit（若有微调）**

```bash
git add -A && git commit -m "chore: 输入栏重设计验收微调

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```
