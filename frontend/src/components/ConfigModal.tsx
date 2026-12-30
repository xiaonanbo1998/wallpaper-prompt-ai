import { DeleteOutlined } from '@ant-design/icons'
import { App, Button, Input, Modal, Space, Tag } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { deleteKey, getKeys, saveKey } from '../api/settings'
import type { KeyInfo } from '../api/settings'
import { useConfigStore } from '../stores/configStore'

const PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI（GPT 系）',
  deepseek: 'DeepSeek',
  dashscope: '阿里云百炼（千问）',
  ark: '火山引擎（豆包）',
  ark_coding: '火山引擎 Coding Plan',
}

const PROVIDER_HINTS: Record<string, string> = {
  openai: 'OPENAI_API_KEY，sk- 开头',
  deepseek: 'DEEPSEEK_API_KEY，sk- 开头',
  dashscope: 'DASHSCOPE_API_KEY，sk- 开头',
  ark: 'ARK_API_KEY，ark- 开头，模型需在方舟控制台开通',
  ark_coding: 'ARK_CODING_API_KEY，ark- 开头，Coding Plan 订阅专用 key',
}

export default function ConfigModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp()
  const refreshModels = useConfigStore((s) => s.refreshModels)
  const [rows, setRows] = useState<KeyInfo[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [savingProvider, setSavingProvider] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const next = await getKeys()
      setRows(next)
      setDrafts(Object.fromEntries(next.map((r) => [r.provider, r.key ?? ''])))
    } catch {
      message.error('无法加载密钥配置，请确认后端已启动')
    }
  }, [message])

  useEffect(() => {
    if (open) reload()
  }, [open, reload])

  const maskKey = (k: string | null) =>
    k && k.length > 8 ? `${k.slice(0, 3)}******${k.slice(-4)}` : (k ?? '')

  const save = async (provider: string) => {
    const key = (drafts[provider] ?? '').trim()
    if (!key) return
    setSavingProvider(provider)
    try {
      await saveKey(provider, key)
      message.success(`${PROVIDER_LABELS[provider]} key 已验证并保存`)
      await reload()
      await refreshModels()
    } catch (e) {
      message.error(`保存失败：${(e as Error).message}`)
    } finally {
      setSavingProvider(null)
    }
  }

  const remove = async (provider: string) => {
    try {
      await deleteKey(provider)
    } catch {
      message.error('删除失败，请确认后端已启动')
      return
    }
    message.success('已删除')
    await reload()
    await refreshModels()
  }

  return (
    <Modal title="⚙ LLM 设置" open={open} onCancel={onClose} footer={null} width={560}>
      <p style={{ color: 'var(--muted)', fontSize: 12 }}>
        填入 API key 后点击保存，系统会真实调用一次 API 验证有效性。key 保存在本地 data/secrets.json，不会上传。
      </p>
      {rows.map((r) => (
        <div key={r.provider} style={{ marginBottom: 16 }}>
          <Space>
            <b>{PROVIDER_LABELS[r.provider] ?? r.provider}</b>
            {r.configured ? <Tag color="green">已配置</Tag> : <Tag>未配置</Tag>}
            {r.configured && (
              <Button size="small" danger icon={<DeleteOutlined />} onClick={() => remove(r.provider)}>
                删除
              </Button>
            )}
          </Space>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <Input.Password
              visibilityToggle
              placeholder={r.configured ? maskKey(r.key) : PROVIDER_HINTS[r.provider]}
              value={drafts[r.provider] ?? ''}
              onChange={(e) => setDrafts((d) => ({ ...d, [r.provider]: e.target.value }))}
            />
            <Button type="primary" loading={savingProvider === r.provider}
              disabled={!(drafts[r.provider] ?? '').trim()} onClick={() => save(r.provider)}>
              保存
            </Button>
          </div>
          <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 2 }}>
            {PROVIDER_HINTS[r.provider]}
          </div>
        </div>
      ))}
    </Modal>
  )
}
