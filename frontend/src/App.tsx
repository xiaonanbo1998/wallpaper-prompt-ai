import { SettingOutlined } from '@ant-design/icons'
import { Button, Layout } from 'antd'
import { useEffect, useState } from 'react'
import ChatPanel from './components/ChatPanel'
import ConfigModal from './components/ConfigModal'
import HistoryList from './components/HistoryList'
import ParamPanel from './components/ParamPanel'
import PresetCards from './components/PresetCards'
import { useConfigStore } from './stores/configStore'

export default function App() {
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const [configOpen, setConfigOpen] = useState(false)

  useEffect(() => {
    refreshModels().then(() => {
      const ms = useConfigStore.getState().models
      if (ms.length > 0 && !ms.some((m) => m.available)) setConfigOpen(true)
    })
  }, [refreshModels])

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header
        style={{
          color: '#fff',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span>壁纸提示词智能体</span>
        <Button
          type="text"
          icon={<SettingOutlined />}
          onClick={() => setConfigOpen(true)}
          style={{ color: '#fff' }}
        >
          设置
        </Button>
      </Layout.Header>
      <Layout.Content style={{ display: 'flex', gap: 16, padding: 16 }}>
        <div id="param-panel" style={{ width: 380 }}>
          <PresetCards />
          <ParamPanel />
        </div>
        <div
          id="chat-panel"
          style={{
            flex: 1,
            height: 'calc(100vh - 64px - 32px)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ flex: 1, minHeight: 0 }}>
            <ChatPanel />
          </div>
          <div id="history-list" style={{ maxHeight: 400, overflow: 'auto' }}>
            <HistoryList />
          </div>
        </div>
      </Layout.Content>
      <ConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
    </Layout>
  )
}
