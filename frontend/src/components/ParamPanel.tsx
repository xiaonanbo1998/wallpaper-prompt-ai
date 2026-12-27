import { useEffect, useState } from 'react'
import { AutoComplete, Card, Col, Form, Input, Row, Select } from 'antd'
import { getJSON } from '../api/client'
import { useConfigStore } from '../stores/configStore'

const RATIOS = ['16:9', '9:16', '1:1', '4:3', '21:9']
const RESOLUTIONS = ['1080p', '2K', '4K']
const STYLES = ['写实摄影', '赛博朋克', '吉卜力', '极简', '油画', '国风']
const TONES = ['冷色', '暖色', '黑白', '高饱和', '低饱和', '霓虹']
const TEXTURES = ['写实', '油画', '水彩', '3D渲染', '胶片颗粒', '磨砂']

const TARGET_MODELS = [
  { value: 'gpt', label: 'GPT系' },
  { value: 'kling', label: '可灵' },
  { value: 'jimeng', label: '即梦' },
] as const

interface LLMModelInfo {
  name: string
  provider: string
  vision: boolean
  available: boolean
}

function LLMSelect() {
  const llmName = useConfigStore((s) => s.llmName)
  const setLLMName = useConfigStore((s) => s.setLLMName)
  const [models, setModels] = useState<LLMModelInfo[]>([])

  useEffect(() => {
    getJSON<LLMModelInfo[]>('/models')
      .then(setModels)
      .catch(() => setModels([]))
  }, [])

  return (
    <Select
      value={llmName || undefined}
      onChange={(v) => setLLMName(v)}
      placeholder="选择 LLM"
      style={{ width: '100%' }}
      options={models.map((m) => ({
        value: m.name,
        label: `${m.name} (${m.available ? '可用' : '缺 key'})`,
        disabled: !m.available,
      }))}
    />
  )
}

export default function ParamPanel() {
  const targetModel = useConfigStore((s) => s.targetModel)
  const setTargetModel = useConfigStore((s) => s.setTargetModel)
  const { config, setField } = useConfigStore()
  return (
    <Card title="图片参数" style={{ width: 380 }}>
      <Form layout="vertical" size="small">
        <Row gutter={8}>
          <Col span={12}>
            <Form.Item label="目标模型">
              <Select
                value={targetModel}
                onChange={(v) => setTargetModel(v)}
                options={TARGET_MODELS.map((o) => ({ ...o }))}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="LLM">
              <LLMSelect />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={8}>
          <Col span={12}>
            <Form.Item label="画幅比例">
              <Select value={config.aspect_ratio} onChange={(v) => setField('aspect_ratio', v)}
                options={RATIOS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="分辨率">
              <Select value={config.resolution} onChange={(v) => setField('resolution', v)}
                options={RESOLUTIONS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="风格">
          <AutoComplete value={config.style} onChange={(v) => setField('style', v)}
            options={STYLES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="色调">
          <AutoComplete value={config.color_tone} onChange={(v) => setField('color_tone', v)}
            options={TONES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="质感">
          <AutoComplete value={config.texture} onChange={(v) => setField('texture', v)}
            options={TEXTURES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="补充描述">
          <Input.TextArea rows={2} value={config.extra}
            onChange={(e) => setField('extra', e.target.value)} />
        </Form.Item>
      </Form>
    </Card>
  )
}
