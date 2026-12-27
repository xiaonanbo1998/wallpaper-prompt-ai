import { getJSON, sendJSON } from './client'
import type { HistoryDTO, PresetDTO } from '../types'

export const listPresets = () => getJSON<PresetDTO[]>('/presets')
export const listTemplates = () => getJSON<PresetDTO[]>('/templates')
export const saveTemplate = (p: PresetDTO) => sendJSON<PresetDTO>('/templates', 'POST', p)
export const deleteTemplate = (id: number) => sendJSON(`/templates/${id}`, 'DELETE', null)
export const listHistory = () => getJSON<HistoryDTO[]>('/history')
export const deleteHistory = (id: number) => sendJSON(`/history/${id}`, 'DELETE', null)
