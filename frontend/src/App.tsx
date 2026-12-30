import { BulbFilled, BulbOutlined, SettingOutlined } from '@ant-design/icons'
import { App as AntApp, Button, ConfigProvider, Select, theme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { useEffect, useLayoutEffect, useState } from 'react'
import ChatPanel from './components/ChatPanel'
import ConfigModal from './components/ConfigModal'
import ConversationSidebar from './components/ConversationSidebar'
import { useConversationStore } from './stores/conversationStore'
import { useConfigStore } from './stores/configStore'

const THEME_STORAGE_KEY = 'wallpaper-prompt-theme'
const lightTheme = {
  token: { colorPrimary: '#067987', borderRadius: 8 },
}
const darkTheme = {
  algorithm: theme.darkAlgorithm,
  token: {
    ...lightTheme.token,
    colorPrimary: '#55c5cc',
    colorTextLightSolid: '#0b0b0b',
    colorBgLayout: '#0b0b0b',
    colorBgContainer: '#151515',
    colorBgElevated: '#1b1b1b',
    colorBorder: '#414141',
    colorBorderSecondary: '#303030',
  },
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark'
    } catch (error) {
      console.warn('无法读取外观偏好', error)
      return false
    }
  })

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light'
    return () => { delete document.documentElement.dataset.theme }
  }, [darkMode])

  const toggleTheme = () => {
    const next = !darkMode
    setDarkMode(next)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light')
    } catch (error) {
      console.warn('无法保存外观偏好', error)
    }
  }

  return (
    <ConfigProvider theme={darkMode ? darkTheme : lightTheme} locale={zhCN}>
      <AntApp component={false}>
        <Workspace darkMode={darkMode} toggleTheme={toggleTheme} />
      </AntApp>
    </ConfigProvider>
  )
}

function Workspace({ darkMode, toggleTheme }: { darkMode: boolean; toggleTheme: () => void }) {
  const refreshModels = useConfigStore((s) => s.refreshModels)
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
    <>
      <header className="app-header" style={{ height: 'var(--header-h)' }}>
        <span className="brand">
          壁纸提示词 <small>只生成提示词 · 本机工具</small>
        </span>
        <div className="app-header-actions">
          <Select
            value={llmName || undefined}
            onChange={setLLMName}
            placeholder="选择 LLM"
            className="llm-select"
            size="small"
            options={models.map((m) => ({
              value: m.name,
              label: `${m.name}${m.available ? '' : '（缺 key）'}`,
              disabled: !m.available,
            }))}
          />
          <Button
            type="text"
            icon={darkMode ? <BulbFilled /> : <BulbOutlined />}
            aria-label="深色模式"
            aria-pressed={darkMode}
            title={darkMode ? '切换为浅色模式' : '切换为深色模式'}
            onClick={toggleTheme}
            style={{ color: 'var(--muted)' }}
          />
          <Button
            type="text"
            icon={<SettingOutlined />}
            aria-label="设置"
            onClick={() => setConfigOpen(true)}
            style={{ color: 'var(--muted)' }}
          />
        </div>
      </header>
      <div className="app-layout">
        <div id="conversation-sidebar" className="conv-sidebar">
          <ConversationSidebar />
        </div>
        <div id="chat-panel" style={{ minWidth: 0, height: '100%' }}>
          <ChatPanel />
        </div>
      </div>
      <ConfigModal open={configOpen} onClose={() => setConfigOpen(false)} />
    </>
  )
}
