import { create } from 'zustand'
import { getJSON } from '../api/client'

export interface ImageConfig {
  aspect_ratio: string
  resolution: string
  style: string
  color_tone: string
  texture: string
  extra: string
}

export const DEFAULT_CONFIG: ImageConfig = {
  aspect_ratio: '16:9',
  resolution: '1080p',
  style: '',
  color_tone: '',
  texture: '',
  extra: '',
}

export interface ModelInfoDTO {
  name: string
  provider: string
  vision: boolean
  available: boolean
}

interface ConfigState {
  config: ImageConfig
  targetModel: 'gpt' | 'kling' | 'jimeng'
  llmName: string
  models: ModelInfoDTO[]
  /** 待填入对话框的配置摘要（模板/参数变更时由各面板写入，ChatPanel 消费） */
  pendingDraftText: string | null
  refreshModels: () => Promise<void>
  setField: (k: keyof ImageConfig, v: string) => void
  setTargetModel: (v: 'gpt' | 'kling' | 'jimeng') => void
  setLLMName: (v: string) => void
  applySuggestion: (partial: Partial<ImageConfig>) => void
  /** 生成配置摘要并标记待填入对话框 */
  queueDraftText: (note?: string) => void
  /** ChatPanel 取走待填文本 */
  takeDraftText: () => string | null
  reset: () => void
}

const FIELD_LABELS: Record<keyof ImageConfig, string> = {
  aspect_ratio: '画幅',
  resolution: '分辨率',
  style: '风格',
  color_tone: '色调',
  texture: '质感',
  extra: '补充',
}

export function describeConfig(config: ImageConfig, targetModel: string): string {
  const parts = [
    `目标模型 ${targetModel}`,
    ...(Object.entries(config) as [keyof ImageConfig, string][])
      .filter(([, v]) => v)
      .map(([k, v]) => `${FIELD_LABELS[k]} ${v}`),
  ]
  return `按以下配置生成：${parts.join('，')}`
}

export const useConfigStore = create<ConfigState>((set, get) => ({
  config: DEFAULT_CONFIG,
  targetModel: 'gpt',
  llmName: '',
  models: [],
  pendingDraftText: null,
  refreshModels: async () => {
    try {
      const models = await getJSON<ModelInfoDTO[]>('/models')
      set({ models })
    } catch {
      /* 后端不可达时保留现状 */
    }
  },
  setField: (k, v) => set((s) => ({ config: { ...s.config, [k]: v } })),
  setTargetModel: (v) => set({ targetModel: v }),
  setLLMName: (v) => set({ llmName: v }),
  applySuggestion: (partial) =>
    set((s) => ({ config: { ...s.config, ...partial } })),
  queueDraftText: (note) => {
    const { config, targetModel } = get()
    const summary = describeConfig(config, targetModel)
    set({ pendingDraftText: note ? `${summary}（${note}）` : summary })
  },
  takeDraftText: () => {
    const t = get().pendingDraftText
    if (t !== null) set({ pendingDraftText: null })
    return t
  },
  reset: () => set({ config: DEFAULT_CONFIG }),
}))
