import { Button, Card, List, Popconfirm } from 'antd'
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
    <Card title="生成历史" size="small">
      <List
        size="small"
        dataSource={items}
        rowKey={(r) => r.id}
        renderItem={(r) => (
          <List.Item
            actions={[
              <Popconfirm
                key="d"
                title="删除该记录？"
                onConfirm={async () => {
                  await deleteHistory(r.id)
                  reload()
                }}
              >
                <Button type="link" danger size="small">
                  删除
                </Button>
              </Popconfirm>,
            ]}
          >
            <List.Item.Meta
              title={r.prompt.slice(0, 60)}
              description={`${r.target_model} · ${r.llm_used} · ${r.created_at}`}
            />
          </List.Item>
        )}
      />
    </Card>
  )
}
