import { CopyOutlined } from '@ant-design/icons'
import { App, Tooltip } from 'antd'

export interface ResultTag {
  key: string
  label: string
}

export default function ResultCard({
  prompt,
  tags,
  onCopy,
}: {
  prompt: string
  tags: ResultTag[]
  onCopy?: () => void
}) {
  const { message } = App.useApp()
  const copy = () => {
    navigator.clipboard
      .writeText(prompt)
      .then(() => message.success('已复制'))
      .catch(() => message.error('复制失败'))
    onCopy?.()
  }
  return (
    <div className="result-card">
      <div className="rc-head">
        <span className="rc-title">生成结果</span>
      </div>
      <div className="rc-body">{prompt}</div>
      {/* 关键配置以 tag 形式展示（画幅/分辨率等来自发送时刻参数快照） */}
      {tags.length > 0 && (
        <div className="rc-tags">
          {tags.map((t) => (
            <span key={t.key} className="tag">
              {t.label}
            </span>
          ))}
        </div>
      )}
      {/* DeepSeek 式：操作按钮放气泡底部（bug 反馈 2） */}
      <div className="rc-foot">
        <Tooltip title="复制" trigger={['hover', 'focus']}>
          <button type="button" className="message-action" aria-label="复制" onClick={copy}>
            <CopyOutlined />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
