import { create } from 'zustand'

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

interface ConfigState {
  config: ImageConfig
  targetModel: 'gpt' | 'kling' | 'jimeng'
  llmName: string
  setField: (k: keyof ImageConfig, v: string) => void
  setTargetModel: (v: 'gpt' | 'kling' | 'jimeng') => void
  setLLMName: (v: string) => void
  applySuggestion: (partial: Partial<ImageConfig>) => void
  reset: () => void
}

export const useConfigStore = create<ConfigState>((set) => ({
  config: DEFAULT_CONFIG,
  targetModel: 'gpt',
  llmName: '',
  setField: (k, v) => set((s) => ({ config: { ...s.config, [k]: v } })),
  setTargetModel: (v) => set({ targetModel: v }),
  setLLMName: (v) => set({ llmName: v }),
  applySuggestion: (partial) =>
    set((s) => ({ config: { ...s.config, ...partial } })),
  reset: () => set({ config: DEFAULT_CONFIG }),
}))
