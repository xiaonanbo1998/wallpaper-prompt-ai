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

export interface HistoryDTO {
  id: number
  prompt: string
  image_config_json: string
  target_model: string
  llm_used: string
  created_at: string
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
  role: 'user' | 'assistant'
  text: string
  image_ids: string[]
  purposes: string[]
  created_at: string
}

export interface ConversationDetailDTO extends ConversationDTO {
  messages: MessageDTO[]
}
