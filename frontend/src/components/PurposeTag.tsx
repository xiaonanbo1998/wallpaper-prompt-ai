import { Dropdown } from 'antd'

const PURPOSE_OPTIONS = [
  { key: 'analyze', label: '分析风格' },
  { key: 'basis', label: '生成依据' },
]

export type ImagePurpose = 'analyze' | 'basis'

export default function PurposeTag({
  value,
  onChange,
  readOnly = false,
}: {
  value: ImagePurpose
  onChange?: (v: ImagePurpose) => void
  readOnly?: boolean
}) {
  const label = value === 'analyze' ? '分析风格' : '生成依据'
  if (readOnly) return <span className="purpose-tag readonly">{label}</span>
  return (
    <Dropdown
      menu={{ items: PURPOSE_OPTIONS, onClick: ({ key }) => onChange?.(key as ImagePurpose) }}
      trigger={['click']}
    >
      <span
        className={`purpose-tag ${value === 'basis' ? 'basis' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {label} ▾
      </span>
    </Dropdown>
  )
}
