import { Button, Modal, message } from 'antd'
import { useEffect, useState } from 'react'
import { listPresets, listTemplates, saveTemplate, deleteTemplate } from '../api/library'
import type { PresetDTO } from '../types'
import { useConfigStore } from '../stores/configStore'

export default function PresetCards() {
  const [presets, setPresets] = useState<PresetDTO[]>([])
  const [templates, setTemplates] = useState<PresetDTO[]>([])
  const { applySuggestion, config, targetModel, setTargetModel, queueDraftText } = useConfigStore()

  useEffect(() => {
    listPresets().then(setPresets)
    listTemplates().then(setTemplates)
  }, [])

  const apply = (p: PresetDTO) => {
    applySuggestion({ aspect_ratio: p.aspect_ratio, resolution: p.resolution,
      style: p.style, color_tone: p.color_tone, texture: p.texture, extra: p.extra })
    setTargetModel(p.target_model as never)
    // applySuggestion/setTargetModel 是异步 set，摘要生成放在下一拍以读到新值
    setTimeout(() => queueDraftText(`预设「${p.name}」已应用`), 0)
    message.success(`已应用预设：${p.name}`)
  }

  const saveCurrent = async () => {
    await saveTemplate({ name: `我的模板-${Date.now()}`, ...config, target_model: targetModel, remark: '' })
    setTemplates(await listTemplates())
  }

  return (
    <div>
      <div className="section-title">预设模板</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {presets.map((p) => (
          <div key={p.name} className="preset-chip" onClick={() => apply(p)}>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{p.target_model} · {p.aspect_ratio}</div>
          </div>
        ))}
        {templates.map((p) => (
          <div key={`t-${p.id}`} className="preset-chip mine" onClick={() => apply(p)}>
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
            <span className="chip-del" onClick={(e) => {
              e.stopPropagation()
              Modal.confirm({ title: '确认删除？', onOk: async () => {
                await deleteTemplate(p.id!)
                setTemplates(await listTemplates())
              }})
            }}>✕</span>
          </div>
        ))}
      </div>
      <Button block type="dashed" size="small" style={{ marginTop: 8 }}
        onClick={saveCurrent}>＋ 存当前参数为模板</Button>
    </div>
  )
}
