import { Button, Card, Popconfirm, Space, Tag, message } from 'antd'
import { useEffect, useState } from 'react'
import { listPresets, listTemplates, saveTemplate, deleteTemplate } from '../api/library'
import type { PresetDTO } from '../types'
import { useConfigStore } from '../stores/configStore'

export default function PresetCards() {
  const [presets, setPresets] = useState<PresetDTO[]>([])
  const [templates, setTemplates] = useState<PresetDTO[]>([])
  const { applySuggestion, config, targetModel, setTargetModel } = useConfigStore()

  useEffect(() => {
    listPresets().then(setPresets)
    listTemplates().then(setTemplates)
  }, [])

  const apply = (p: PresetDTO) => {
    applySuggestion({ aspect_ratio: p.aspect_ratio, resolution: p.resolution,
      style: p.style, color_tone: p.color_tone, texture: p.texture, extra: p.extra })
    setTargetModel(p.target_model as never)
    message.success(`已应用预设：${p.name}`)
  }

  const saveCurrent = async () => {
    await saveTemplate({ name: `我的模板-${Date.now()}`, ...config, target_model: targetModel, remark: '' })
    setTemplates(await listTemplates())
  }

  return (
    <Card title="预设模板" size="small">
      <Space wrap>
        {presets.map((p) => (
          <Card key={p.name} size="small" style={{ width: 220 }}
            actions={[<Button key="apply" type="link" onClick={() => apply(p)}>一键套用</Button>]}>
            <b>{p.name}</b>
            <div><Tag>{p.target_model}</Tag><Tag>{p.aspect_ratio}</Tag></div>
            <div style={{ fontSize: 12 }}>{p.remark}</div>
          </Card>
        ))}
        {templates.map((p) => (
          <Card key={`t-${p.id}`} size="small" style={{ width: 220 }}
            actions={[
              <Button key="a" type="link" onClick={() => apply(p)}>套用</Button>,
              <Popconfirm key="d" title="确认删除？" onConfirm={async () => {
                await deleteTemplate(p.id!)
                setTemplates(await listTemplates())
              }}><Button type="link" danger>删除</Button></Popconfirm>,
            ]}>
            <b>{p.name}</b>
          </Card>
        ))}
        <Button onClick={saveCurrent}>💾 存当前参数为模板</Button>
      </Space>
    </Card>
  )
}
