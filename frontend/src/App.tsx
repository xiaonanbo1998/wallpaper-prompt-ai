import { SettingOutlined } from '@ant-design/icons'
import { Button, Layout, Select } from 'antd'
import { useEffect, useState } from 'react'
import ChatPanel from './components/ChatPanel'
import ConfigModal from './components/ConfigModal'
import ConversationSidebar from './components/ConversationSidebar'
import HistoryList from './components/HistoryList'
import ParamPanel from './components/ParamPanel'
import PresetCards from './components/PresetCards'
import { useConversationStore } from './stores/conversationStore'
import { useConfigStore } from './stores/configStore'

const TARGET_MODELS: { value: 'gpt' | 'kling' | 'jimeng'; label: string }[] = [
  { value: 'gpt', label: 'GPT系' },
  { value: 'kling', label: '可灵' },
  { value: 'jimeng', label: '即梦' },
]

export default function App() {
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const targetModel = useConfigStore((s) => s.targetModel)
  const setTargetModel = useConfigStore((s) => s.setTargetModel)
  const llmName = useConfigStore((s) => s.llmName)
  const setLLMName = useConfigStore((s) => s.setLLMName)
  const models = useConfigStore((s) => s.models)
  const loadConversations = useConversationStore((s) => s.loadConversations)
  const [configOpen, setConfigOpen] = useState(false)

  useEffect(() => {
    refreshModels().then(() => {
      const ms = useConfigStore.getState().models
      if (ms.length > 0 && !ms.some((m) => m.available)) setConfigOpen(true)
    })
    loadConversations()
  }, [refreshModels, loadConversations])

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header
        style={{
          color: '#2b3a3c',
          background: '#fff',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid #d9dcdb',
          height: 56,
          lineHeight: '56px',
          padding: '0 16px',
        }}
      >
        <span style={{ fontWeight: 650, fontSize: 17 }}>壁纸提示词</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Select
            value={targetModel}
            onChange={setTargetModel}
            options={TARGET_MODELS}
            style={{ width: 120 }}
            size="middle"
          />
          <Select
            value={llmName || undefined}
            onChange={setLLMName}
            placeholder="选择 LLM"
            style={{ width: 180 }}
            options={models.map((m) => ({
              value: m.name,
              label: `${m.name} (${m.available ? '可用' : '缺 key'})`,
              disabled: !m.available,
            }))}
          />
          <Button
            type="text"
            icon={<SettingOutlined />}
            onClick={() => setConfigOpen(true)}
            style={{ color: '#2b3a3c' }}
          />
        </div>
      </Layout.Header>
      <Layout.Content style={{ display: 'flex', height: 'calc(100vh - 56px)' }}>
        <div id="conversation-sidebar" style={{ width: 240, borderRight: '1px solid #d9dcdb' }}>
          <ConversationSidebar />
        </div>
        <div id="chat-panel" style={{ flex: 1, minWidth: 0, height: '100%' }}>
          <ChatPanel />
        </div>
        <div
          id="param-sidebar"
          style={{ width: 320, borderLeft: '1px solid #d9dcdb', overflowY: 'auto' }}
        >
          <PresetCards />
          <ParamPanel />
          <HistoryList />
        </div>
      </Layout.Content>
      <ConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
    </Layout>
  )
}
