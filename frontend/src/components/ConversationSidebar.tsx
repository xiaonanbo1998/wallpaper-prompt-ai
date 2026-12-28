import { DeleteOutlined, EditOutlined, PlusOutlined, PushpinOutlined } from '@ant-design/icons'
import { Button, Input, Popconfirm, message } from 'antd'
import { useState } from 'react'
import { useConversationStore } from '../stores/conversationStore'

export default function ConversationSidebar() {
  const conversations = useConversationStore((s) => s.conversations)
  const currentId = useConversationStore((s) => s.currentId)
  const loadConversations = useConversationStore((s) => s.loadConversations)
  const selectConversation = useConversationStore((s) => s.selectConversation)
  const newConversation = useConversationStore((s) => s.newConversation)
  const renameConversation = useConversationStore((s) => s.renameConversation)
  const pinConversation = useConversationStore((s) => s.pinConversation)
  const removeConversation = useConversationStore((s) => s.removeConversation)

  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')

  const pinned = conversations.filter((c) => c.pinned)
  const rest = conversations.filter((c) => !c.pinned)

  const startEdit = (id: number, title: string) => {
    setEditingId(id)
    setDraft(title)
  }
  const commitEdit = async () => {
    if (editingId && draft.trim()) {
      try {
        await renameConversation(editingId, draft.trim())
      } catch {
        message.error('改名失败')
      }
    }
    setEditingId(null)
  }

  const renderItem = (c: (typeof conversations)[number]) => (
    <div
      key={c.id}
      className="conv-item"
      onClick={() => selectConversation(c.id)}
      style={{
        padding: '8px 10px',
        borderRadius: 8,
        cursor: 'pointer',
        marginBottom: 2,
        background: currentId === c.id ? 'var(--accent-soft)' : 'transparent',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
      onMouseEnter={(e) => {
        if (currentId !== c.id) e.currentTarget.style.background = 'var(--bg)'
      }}
      onMouseLeave={(e) => {
        if (currentId !== c.id) e.currentTarget.style.background = 'transparent'
      }}
    >
      {editingId === c.id ? (
        <Input
          size="small"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPressEnter={commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditingId(null)
          }}
          onBlur={commitEdit}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {c.pinned && <PushpinOutlined style={{ fontSize: 11, color: 'var(--muted)' }} />}
          <span
            style={{
              flex: 1,
              fontSize: 13,
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              color: currentId === c.id ? 'var(--accent)' : 'inherit',
            }}
          >
            {c.title}
          </span>
          <span className="conv-actions" style={{ display: 'flex', gap: 2 }}>
            <Button
              type="text"
              size="small"
              icon={<EditOutlined />}
              onClick={(e) => {
                e.stopPropagation()
                startEdit(c.id, c.title)
              }}
            />
            <Button
              type="text"
              size="small"
              icon={<PushpinOutlined />}
              onClick={(e) => {
                e.stopPropagation()
                pinConversation(c.id, !c.pinned)
              }}
            />
            <Popconfirm
              title="删除该会话？"
              onConfirm={() => {
                removeConversation(c.id)
              }}
            >
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={(e) => e.stopPropagation()}
              />
            </Popconfirm>
          </span>
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
        {new Date(c.updated_at).toLocaleDateString()}
      </div>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 12px 8px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          block
          onClick={() => {
            newConversation()
          }}
        >
          新建会话
        </Button>
        <Input.Search
          placeholder="搜索会话标题"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onSearch={(v) => loadConversations(v)}
        />
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px 12px' }}>
        {pinned.length > 0 && <div className="conv-group-label">置顶</div>}
        {pinned.map(renderItem)}
        {pinned.length > 0 && rest.length > 0 && <div className="conv-group-label">最近</div>}
        {rest.map(renderItem)}
        {conversations.length === 0 && (
          <div style={{ color: 'var(--muted)', fontSize: 12, padding: 16, textAlign: 'center' }}>
            还没有会话，发送第一条消息即可自动创建
          </div>
        )}
      </div>
    </div>
  )
}
