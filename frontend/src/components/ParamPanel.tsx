import { AutoComplete, Col, Form, Input, Row, Select } from 'antd'
import { useConfigStore } from '../stores/configStore'

const RATIOS = ['16:9', '9:16', '1:1', '4:3', '21:9']
const RESOLUTIONS = ['1080p', '2K', '4K']
const STYLES = ['写实摄影', '赛博朋克', '吉卜力', '极简', '油画', '国风']
const TONES = ['冷色', '暖色', '黑白', '高饱和', '低饱和', '霓虹']
const TEXTURES = ['写实', '油画', '水彩', '3D渲染', '胶片颗粒', '磨砂']

export default function ParamPanel() {
  const { config, setField } = useConfigStore()
  return (
    <div style={{ padding: '14px 16px', borderBottom: '1px solid #d9dcdb' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>图片参数</div>
      <Form layout="vertical" size="small">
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
    </div>
  )
}
