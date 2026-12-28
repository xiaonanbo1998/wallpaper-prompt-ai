import { Popconfirm, message } from 'antd'
import { useEffect, useState } from 'react'
import { deleteHistory, listHistory } from '../api/library'
import type { HistoryDTO } from '../types'

export default function HistoryList() {
  const [items, setItems] = useState<HistoryDTO[]>([])
  const reload = () => listHistory().then(setItems)
  useEffect(() => {
    reload()
  }, [])

  return (
    <div style={{ padding: '14px 16px' }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 10 }}>生成历史</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {items.map((r) => (
          <div key={r.id} className="history-item" onClick={() => {
            navigator.clipboard.writeText(r.prompt)
              .then(() => message.success('已复制'))
              .catch(() => message.error('复制失败'))
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, lineHeight: 1.45,
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {r.prompt.slice(0, 120)}
              </div>
              <div style={{ fontSize: 10.5, color: '#4c4c4c', marginTop: 2 }}>
                {r.target_model} · {r.llm_used} · {r.created_at}
              </div>
            </div>
            <div className="history-actions">
              <span onClick={(e) => e.stopPropagation()}>
                <Popconfirm
                  title="删除该记录？"
                  onConfirm={async () => {
                    await deleteHistory(r.id)
                    reload()
                  }}
                >
                  <span className="history-del">✕</span>
                </Popconfirm>
              </span>
              <span style={{ fontSize: 12, color: '#4c4c4c' }}>⧉</span>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div style={{ color: '#4c4c4c', fontSize: 12, padding: 8 }}>暂无历史</div>
        )}
      </div>
    </div>
  )
}
