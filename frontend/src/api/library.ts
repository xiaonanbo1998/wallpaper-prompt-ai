import { getJSON, sendJSON } from './client'
import type { PresetDTO } from '../types'

export const listPresets = () => getJSON<PresetDTO[]>('/presets')
export const listTemplates = () => getJSON<PresetDTO[]>('/templates')
export const saveTemplate = (p: PresetDTO) => sendJSON<PresetDTO>('/templates', 'POST', p)
export const deleteTemplate = (id: number) => sendJSON(`/templates/${id}`, 'DELETE', null)
