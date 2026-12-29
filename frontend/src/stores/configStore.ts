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
  refreshModels: () => Promise<void>
  setField: (k: keyof ImageConfig, v: string) => void
  setTargetModel: (v: 'gpt' | 'kling' | 'jimeng') => void
  setLLMName: (v: string) => void
  applySuggestion: (partial: Partial<ImageConfig>) => void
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

const TARGET_DEFAULTS = { gpt: 'gpt-4o', kling: 'deepseek-chat', jimeng: 'qwen-plus' }

export function describeConfig(config: ImageConfig, targetModel: string): string {
  const parts = [
    `目标模型 ${targetModel}`,
    ...(Object.entries(config) as [keyof ImageConfig, string][])
      .filter(([, v]) => v)
      .map(([k, v]) => `${FIELD_LABELS[k]} ${v}`),
  ]
  return `按以下配置生成：${parts.join('，')}`
}

export const useConfigStore = create<ConfigState>((set) => ({
  config: DEFAULT_CONFIG,
  targetModel: 'gpt',
  llmName: '',
  models: [],
  refreshModels: async () => {
    try {
      const models = await getJSON<ModelInfoDTO[]>('/models')
      set((s) => {
        const available = models.filter((m) => m.available)
        const preferred = TARGET_DEFAULTS[s.targetModel]
        const llmName = available.some((m) => m.name === s.llmName) ? s.llmName
          : (available.find((m) => m.name === preferred) ?? available[0])?.name ?? ''
        return { models, llmName }
      })
    } catch {
      /* 后端不可达时保留现状 */
    }
  },
  setField: (k, v) => set((s) => ({ config: { ...s.config, [k]: v } })),
  setTargetModel: (v) => set((s) => {
    const preferred = TARGET_DEFAULTS[v]
    const available = s.models.filter((m) => m.available)
    const llmName = available.some((m) => m.name === s.llmName) ? s.llmName
      : (available.find((m) => m.name === preferred) ?? available[0])?.name ?? ''
    return { targetModel: v, llmName }
  }),
  setLLMName: (v) => set({ llmName: v }),
  applySuggestion: (partial) =>
    set((s) => ({ config: { ...s.config, ...partial } })),
  reset: () => set({ config: DEFAULT_CONFIG }),
}))
