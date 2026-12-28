import { Popover, Segmented, AutoComplete, Tag, message, Button, Modal } from 'antd'
import { useEffect, useState } from 'react'
import { useConfigStore } from '../stores/configStore'
import { listPresets, listTemplates, saveTemplate, deleteTemplate } from '../api/library'
import type { PresetDTO } from '../types'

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

function Chip({ label, value, dim, compact, open: openProp, onOpenChange, children }: {
  label: string; value?: string; dim?: boolean; compact?: boolean
  open?: boolean; onOpenChange?: (v: boolean) => void
  children: React.ReactNode
}) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = onOpenChange ?? setOpenState
  return (
    <Popover content={children} trigger="click" open={open} onOpenChange={setOpen}
      arrow={false} overlayInnerStyle={{ background: '#232323', border: '1px solid #3a3a3a', color: '#ddd' }}>
      <span className="jm-chip"
        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4,
          padding: compact ? '2px 8px' : '4px 10px', borderRadius: 14, fontSize: compact ? 11 : 12,
          background: '#2a2a2a', color: '#bbb', userSelect: 'none' }}>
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
      <div className="jm-label" style={{ fontSize: 11, color: '#888', marginBottom: 6 }}>画幅比例</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
        {RATIOS_8.map((r) => {
          const [w, h] = RATIO_SHAPES[r]
          const active = config.aspect_ratio === r
          return (
            <div key={r} onClick={() => set('aspect_ratio', r)}
              style={{ padding: '7px 2px', borderRadius: 8, textAlign: 'center', fontSize: 11, cursor: 'pointer',
                background: active ? '#2c4a6e' : '#2a2a2a',
                color: active ? '#fff' : '#bbb',
                border: active ? '1px solid #4a7ab5' : '1px solid transparent' }}>
              <span style={{ display: 'inline-block', width: w, height: h, border: '1.5px solid currentColor', borderRadius: 2, marginBottom: 3 }} />
              <br />{r}
            </div>
          )
        })}
      </div>
      <div className="jm-label" style={{ fontSize: 11, color: '#888', margin: '12px 0 6px' }}>分辨率</div>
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
        await saveTemplate({ name: `我的模板-${Date.now()}`, ...config, target_model: targetModel, remark: '' })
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
            onClick={(e) => {
              e.stopPropagation()
              if (p.id == null) return
              Modal.confirm({
                title: `确认删除模板「${p.name}」？`,
                onOk: async () => {
                  await deleteTemplate(p.id!)
                  setTemplates(await listTemplates())
                },
              })
            }}>删除</span>
        </div>
      ))}
    </div>
  )
}

export default function ConfigToolbar({ compact }: { compact?: boolean }) {
  const { config, targetModel, setTargetModel, applySuggestion, queueDraftText } = useConfigStore()
  const [presetOpen, setPresetOpen] = useState(false)

  const apply = (p: PresetDTO) => {
    applySuggestion({ aspect_ratio: p.aspect_ratio, resolution: p.resolution,
      style: p.style, color_tone: p.color_tone, texture: p.texture, extra: p.extra })
    if (['gpt', 'kling', 'jimeng'].includes(p.target_model)) setTargetModel(p.target_model as 'gpt' | 'kling' | 'jimeng')
    // applySuggestion/setTargetModel 是异步 set，摘要生成放在下一拍以读到新值
    setTimeout(() => queueDraftText(`预设「${p.name}」已应用`), 0)
    message.success(`已应用预设：${p.name}`)
    setPresetOpen(false)
  }

  return (
    <div className="jm-toolbar" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Chip compact={compact} label="🖼 比例·分辨率" value={`${config.aspect_ratio} · ${config.resolution}`}>
        <RatioResolutionPopover />
      </Chip>
      <Chip compact={compact} label="风格" value={config.style}>
        <TextPopover field="style" label="风格" options={STYLES} />
      </Chip>
      <Chip compact={compact} label="色调" value={config.color_tone}>
        <TextPopover field="color_tone" label="色调" options={TONES} />
      </Chip>
      <Chip compact={compact} label="质感" value={config.texture}>
        <TextPopover field="texture" label="质感" options={TEXTURES} />
      </Chip>
      <Chip compact={compact} label="⭐ 预设" value="" open={presetOpen} onOpenChange={setPresetOpen}>
        <div style={{ width: 300, maxHeight: 320, overflowY: 'auto' }}>
          <PresetList onApply={apply} />
        </div>
      </Chip>
      <Chip compact={compact} label="目标模型" value={TARGET_MODELS.find((t) => t.value === targetModel)?.label}>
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
