import { Button, Card, Checkbox, Tag } from 'antd'
import { useState } from 'react'
import type { ImageConfig } from '../stores/configStore'
import { useConfigStore } from '../stores/configStore'

const LABELS: Record<keyof ImageConfig, string> = {
  aspect_ratio: '画幅',
  resolution: '分辨率',
  style: '风格',
  color_tone: '色调',
  texture: '质感',
  extra: '补充',
}

export default function SuggestionCard({
  suggestion,
  onClose,
}: {
  suggestion: Partial<ImageConfig>
  onClose: () => void
}) {
  const { config, applySuggestion } = useConfigStore()
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const fields = Object.entries(suggestion).filter(([, v]) => v) as [keyof ImageConfig, string][]

  const apply = () => {
    const patch: Partial<ImageConfig> = {}
    for (const [k] of fields) if (checked.has(k as string)) patch[k] = suggestion[k]
    applySuggestion(patch)
    onClose()
  }

  return (
    <Card
      size="small"
      title="📷 图片分析 — 参数建议（请确认）"
      extra={
        <Button type="link" onClick={onClose}>
          忽略
        </Button>
      }
    >
      {fields.map(([k, v]) => (
        <div key={k as string}>
          <Checkbox
            checked={checked.has(k as string)}
            onChange={(e) =>
              setChecked((s) =>
                new Set(e.target.checked ? [...s, k as string] : [...s].filter((x) => x !== k)),
              )
            }
          >
            {LABELS[k]}：<Tag>{v}</Tag>
            {config[k] && config[k] !== v && <span style={{ color: '#999' }}>（当前：{config[k]}）</span>}
          </Checkbox>
        </div>
      ))}
      <Button type="primary" size="small" disabled={checked.size === 0} onClick={apply}>
        应用到面板
      </Button>
    </Card>
  )
}
