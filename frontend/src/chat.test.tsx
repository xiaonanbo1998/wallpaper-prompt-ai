// @vitest-environment jsdom
import { act, cleanup, fireEvent, render as renderUI, screen, waitFor } from '@testing-library/react'
import { App as AntApp } from 'antd'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import ChatPanel from './components/ChatPanel'
import ConfigToolbar from './components/ConfigToolbar'
import ConversationSidebar from './components/ConversationSidebar'
import { DEFAULT_CONFIG, useConfigStore } from './stores/configStore'
import { useConversationStore } from './stores/conversationStore'

const available = [
  { name: 'gpt-4o', provider: 'openai', vision: true, available: false },
  { name: 'deepseek-chat', provider: 'deepseek', vision: false, available: true },
]

function render(ui: ReactNode) {
  return renderUI(ui, {
    wrapper: ({ children }) => <AntApp component={false}>{children}</AntApp>,
  })
}

function setGeometry(element: HTMLElement, height: number, scrollHeight: number) {
  Object.defineProperties(element, {
    clientHeight: { configurable: true, value: height },
    scrollHeight: { configurable: true, value: scrollHeight },
  })
}

function sse(events: { event: string; data: Record<string, unknown> }[]) {
  return new Response(events.map(({ event, data }) =>
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''))
}

beforeEach(() => {
  useConversationStore.setState({ conversations: [], currentId: null, messages: [], loading: false, fetchSeq: 0 })
  useConfigStore.getState().reset()
  useConfigStore.setState({ targetModel: 'gpt', llmName: '', models: [] })
  vi.stubGlobal('fetch', vi.fn())
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false, addListener: vi.fn(), removeListener: vi.fn(),
  })))
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({
    matches: false, addListener: vi.fn(), removeListener: vi.fn(),
  })) })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('toggles the dark theme, remembers it across mounts, and switches back', async () => {
  vi.mocked(fetch).mockImplementation(async () => new Response('[]'))
  const { unmount } = renderUI(<App />)
  const theme = screen.getByRole('button', { name: '深色模式' })
  expect(theme.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(theme)
  expect(theme.getAttribute('aria-pressed')).toBe('true')
  expect(document.documentElement.dataset.theme).toBe('dark')
  unmount()

  renderUI(<App />)
  const restored = screen.getByRole('button', { name: '深色模式' })
  expect(restored.getAttribute('aria-pressed')).toBe('true')
  expect(document.documentElement.dataset.theme).toBe('dark')
  await act(async () => fireEvent.click(restored))
  expect(restored.getAttribute('aria-pressed')).toBe('false')
  expect(document.documentElement.dataset.theme).toBe('light')
})

describe('chat feedback regressions', () => {
  it('clears the sent draft while generation is pending and preserves the next draft', async () => {
    let release!: (response: Response) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    const sentConfig = { aspect_ratio: '9:16', resolution: '4K', style: '写实摄影', color_tone: '冷色', texture: '写实', extra: '留白' }
    useConfigStore.setState({ config: sentConfig, targetModel: 'jimeng', llmName: 'deepseek-chat' })
    render(<ChatPanel />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox')
    fireEvent.change(input, { target: { value: '已发送文字' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('已发送文字', { selector: '.bubble' })).toBeTruthy()
    expect(input.value).toBe('')
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toMatchObject({
      image_config: sentConfig, target_model: 'jimeng', llm_name: 'deepseek-chat',
    })
    expect(useConfigStore.getState()).toMatchObject({
      config: DEFAULT_CONFIG, targetModel: 'jimeng', llmName: 'deepseek-chat',
    })
    expect(screen.getByText('写实摄影', { selector: '.msg.user .tag' })).toBeTruthy()
    fireEvent.change(input, { target: { value: '下一条草稿' } })
    act(() => useConfigStore.getState().setField('style', '国风'))
    await act(async () => release(sse([{ event: 'final', data: { prompt: '生成结果内容' } }])))
    expect(screen.getByText('生成结果内容')).toBeTruthy()
    expect(input.value).toBe('下一条草稿')
    expect(screen.getByText('写实摄影', { selector: '.msg.assistant .tag' })).toBeTruthy()
    expect(useConfigStore.getState().config.style).toBe('国风')
  })

  it('opens conversation actions without selecting the conversation', async () => {
    useConversationStore.setState({ conversations: [{
      id: 7, title: '待改名', pinned: false, created_at: '2026-12-30', updated_at: '2026-12-30',
    }] })
    render(<ConversationSidebar />)
    expect(screen.queryByRole('menuitem', { name: '重命名' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '待改名的会话操作' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /重命名/ }))
    expect(screen.getByDisplayValue('待改名')).toBeTruthy()
    expect(useConversationStore.getState().currentId).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('clears a configured style without resetting other options', async () => {
    useConfigStore.getState().applySuggestion({ style: '写实摄影', color_tone: '冷色' })
    render(<ConfigToolbar />)
    fireEvent.click(screen.getByText('写实摄影'))
    const clear = await screen.findByRole('button', { name: '清空风格' })
    expect(clear.textContent).toBe('')
    fireEvent.click(clear)
    expect(useConfigStore.getState().config).toMatchObject({ style: '', color_tone: '冷色' })
  })

  it('opens the selected sent reference image in a preview', async () => {
    const getStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => getStyle(element))
    useConversationStore.setState({ messages: [{
      role: 'user', text: '参考图', images: ['/api/uploads/a', '/api/uploads/b'],
    }] })
    render(<ChatPanel />)
    fireEvent.click(screen.getByRole('button', { name: '预览参考图 2' }))
    const preview = await screen.findByRole('dialog')
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('/api/uploads/b')
  })

  it('selects an available model and clears an unavailable selection', async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(available)))
    await useConfigStore.getState().refreshModels()
    expect(useConfigStore.getState().llmName).toBe('deepseek-chat')
    useConfigStore.getState().setLLMName('gpt-4o')
    await useConfigStore.getState().refreshModels()
    expect(useConfigStore.getState().llmName).toBe('deepseek-chat')
  })

  it('binds failed first turns to their conversation and retries without duplicating it', async () => {
    let attempts = 0
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (url === '/api/chat') {
        attempts++
        return attempts === 1
          ? sse([{ event: 'error', data: { message: 'api down', conversation_id: 42 } }])
          : sse([{ event: 'final', data: { prompt: '新提示词', conversation_id: 42 } }])
      }
      return new Response('[]')
    })
    const { container } = render(<ChatPanel />)
    act(() => useConfigStore.getState().setField('style', '油画'))
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '蓝莓壁纸' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(useConversationStore.getState().currentId).toBe(42))
    await waitFor(() => expect(screen.getByText('生成失败：api down')).toBeTruthy())
    expect(container.querySelector('.retry-below .anticon-loading')).toBeNull()
    act(() => useConfigStore.getState().setField('style', '极简'))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByText('新提示词')).toBeTruthy())
    const chatCalls = vi.mocked(fetch).mock.calls.filter(
      ([url]: [RequestInfo | URL, RequestInit?]) => url === '/api/chat',
    )
    expect(JSON.parse(String(chatCalls[1][1]?.body))).toMatchObject({
      conversation_id: 42, image_config: { style: '油画' },
    })
    expect(useConfigStore.getState().config.style).toBe('极简')
  })

  it('does not overwrite a conversation the user switches to while a first turn is in flight', async () => {
    let release!: (response: Response) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    render(<ChatPanel />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '蓝莓壁纸' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    act(() => useConversationStore.setState({ currentId: 7, messages: [], fetchSeq: 1 }))
    release(sse([{ event: 'final', data: { prompt: '旧会话', conversation_id: 42 } }]))
    await waitFor(() => expect(screen.queryByText('旧会话')).toBeNull())
    expect(useConversationStore.getState().currentId).toBe(7)
  })

  it('scrolls to new messages and preserves the position when reading older messages', () => {
    const { container } = render(<ChatPanel />)
    const list = container.querySelector<HTMLElement>('.chat-messages')!
    setGeometry(list, 200, 800)
    const scroll = vi.fn()
    list.scrollTop = 0
    Object.defineProperty(list, 'scrollTo', { configurable: true, value: scroll })
    act(() => useConversationStore.setState({ messages: [{ role: 'user', text: '新消息' }] }))
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 800 }))
    scroll.mockClear()
    list.scrollTop = 100
    fireEvent.scroll(list)
    act(() => useConversationStore.setState({ messages: [{ role: 'user', text: '新消息' }, { role: 'assistant', text: '新结果' }] }))
    expect(scroll).not.toHaveBeenCalled()
  })

  it('uses icon-only actions with accessible names at the bottom of messages', () => {
    useConversationStore.setState({ messages: [
      { role: 'user', text: '用户消息' },
      { role: 'assistant', text: '生成内容' },
      { role: 'error', text: '失败' },
    ] })
    const { container } = render(<ChatPanel />)
    const actions = container.querySelector('.user-msg-actions')!
    expect(actions.querySelector('button[aria-label="复制"]')).toBeTruthy()
    expect(actions.querySelector('button[aria-label="编辑"]')).toBeTruthy()
    const result = container.querySelector('.result-card')!
    expect(result.querySelector('.rc-body')?.nextElementSibling?.className).toBe('rc-foot')
    expect(result.querySelector('.rc-foot button')).toBeTruthy()
    for (const button of container.querySelectorAll('.user-msg-actions button, .rc-foot button, .retry-below')) {
      expect(button.textContent).toBe('')
    }
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('copies and edits a user message without replacing the current conversation', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    useConversationStore.setState({ currentId: 7, messages: [{ role: 'user', text: '历史问题' }] })
    render(<ChatPanel />)
    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    expect(writeText).toHaveBeenCalledWith('历史问题')
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('历史问题')
    expect(useConversationStore.getState().messages).toHaveLength(1)
  })
})
