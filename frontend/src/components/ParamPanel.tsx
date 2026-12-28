import { AutoComplete, Col, Form, Row, Select } from 'antd'
import { useConfigStore } from '../stores/configStore'

const RATIOS = ['16:9', '9:16', '1:1', '4:3', '21:9']
const RESOLUTIONS = ['1080p', '2K', '4K']
const STYLES = ['写实摄影', '赛博朋克', '吉卜力', '极简', '油画', '国风']
const TONES = ['冷色', '暖色', '黑白', '高饱和', '低饱和', '霓虹']
const TEXTURES = ['写实', '油画', '水彩', '3D渲染', '胶片颗粒', '磨砂']

export default function ParamPanel() {
  const { config, setField, queueDraftText } = useConfigStore()
  const change = (k: keyof typeof config, v: string) => {
    setField(k, v)
    queueDraftText()
  }
  return (
    <div>
      <div className="section-title">图片参数</div>
      <Form layout="vertical" size="small">
        <Row gutter={8}>
          <Col span={12}>
            <Form.Item label="画幅比例">
              <Select value={config.aspect_ratio} onChange={(v) => change('aspect_ratio', v)}
                options={RATIOS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="分辨率">
              <Select value={config.resolution} onChange={(v) => change('resolution', v)}
                options={RESOLUTIONS.map((r) => ({ value: r }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="风格">
          <AutoComplete value={config.style} onChange={(v) => change('style', v)}
            options={STYLES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="色调">
          <AutoComplete value={config.color_tone} onChange={(v) => change('color_tone', v)}
            options={TONES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
        <Form.Item label="质感">
          <AutoComplete value={config.texture} onChange={(v) => change('texture', v)}
            options={TEXTURES.map((s) => ({ value: s }))} placeholder="选择或输入" />
        </Form.Item>
      </Form>
    </div>
  )
}
