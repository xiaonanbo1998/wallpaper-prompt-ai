// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChatPanel from './components/ChatPanel'
import { useConfigStore } from './stores/configStore'
import { useConversationStore } from './stores/conversationStore'

const available = [
  { name: 'gpt-4o', provider: 'openai', vision: true, available: false },
  { name: 'deepseek-chat', provider: 'deepseek', vision: false, available: true },
]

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
  useConversationStore.setState({ currentId: null, messages: [], loading: false, fetchSeq: 0 })
  useConfigStore.setState({ llmName: '', models: [] })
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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('chat feedback regressions', () => {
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
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '蓝莓壁纸' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(useConversationStore.getState().currentId).toBe(42))
    await waitFor(() => expect(screen.getByText('生成失败：api down')).toBeTruthy())
    expect(container.querySelector('.retry-below .anticon-loading')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByText('新提示词')).toBeTruthy())
    const chatCalls = vi.mocked(fetch).mock.calls.filter(
      ([url]: [RequestInfo | URL, RequestInit?]) => url === '/api/chat',
    )
    expect(JSON.parse(String(chatCalls[1][1]?.body)).conversation_id).toBe(42)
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
