import { Layout } from 'antd'
import ChatPanel from './components/ChatPanel'
import ParamPanel from './components/ParamPanel'
import PresetCards from './components/PresetCards'

export default function App() {
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header style={{ color: '#fff' }}>壁纸提示词智能体</Layout.Header>
      <Layout.Content style={{ display: 'flex', gap: 16, padding: 16 }}>
        <div id="param-panel" style={{ width: 380 }}>
          <PresetCards />
          <ParamPanel />
        </div>
        <div id="chat-panel" style={{ flex: 1, height: 'calc(100vh - 64px - 32px)' }}>
          <ChatPanel />
        </div>
      </Layout.Content>
    </Layout>
  )
}
