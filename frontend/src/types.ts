export interface PresetDTO {
  id?: number
  name: string
  aspect_ratio: string
  resolution: string
  style: string
  color_tone: string
  texture: string
  extra: string
  target_model: string
  remark: string
}

export interface ConversationDTO {
  id: number
  title: string
  pinned: boolean
  created_at: string
  updated_at: string
}

export interface MessageDTO {
  id: number
  role: 'user' | 'assistant' | 'error' // error=失败轮错误提示（不进 LLM 上下文，前端渲染错误气泡）
  text: string
  image_ids: string[]
  purposes: string[]
  image_config?: Partial<Record<string, string>> // 发送时刻参数快照（旧记录无此字段）
  created_at: string
}

export interface ConversationDetailDTO extends ConversationDTO {
  messages: MessageDTO[]
}
