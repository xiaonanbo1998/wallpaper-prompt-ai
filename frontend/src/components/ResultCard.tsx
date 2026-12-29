import { Button, message } from 'antd'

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
        <Button size="small" onClick={copy}>
          复制
        </Button>
      </div>
      <div className="rc-body">{prompt}</div>
      {/* 关键配置以 tag 形式展示（画幅/分辨率等来自发送时刻参数快照） */}
      {tags.length > 0 && (
        <div className="rc-tags">
          {tags.map((t) => (
            <span key={t.key} className={`tag${t.key === 'ar' || t.key === 'res' ? ' key' : ''}`}>
              {t.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
