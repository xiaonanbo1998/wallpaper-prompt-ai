const API_BASE = '/api'

export type UploadErrorKind = 'invalid' | 'analysis' | 'network'

export class UploadError extends Error {
  kind: UploadErrorKind
  constructor(kind: UploadErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export interface UploadedResult {
  id: string
  description: string
}

/** 已上传图片（id+描述），ChatPanel/ useChatStream 共用 */
export interface UploadedImage {
  id: string
  description: string
}

function normalizeDetail(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    const msgs = raw.map((d) => (d as { msg?: string })?.msg).filter(Boolean).join('; ')
    return msgs || undefined
  }
  return undefined
}

export async function uploadImage(
  file: File,
  purpose: 'analyze' | 'reference',
): Promise<UploadedResult> {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('purpose', purpose)
  let resp: Response
  try {
    resp = await fetch(`${API_BASE}/uploads`, { method: 'POST', body: fd })
  } catch {
    throw new UploadError('network', '网络错误，上传失败')
  }
  if (!resp.ok) {
    const detailRaw = (await resp.json().catch(() => null))?.detail
    const detail = normalizeDetail(detailRaw)
    const kind: UploadErrorKind =
      resp.status === 503 ? 'analysis' : resp.status === 422 ? 'invalid' : 'network'
    throw new UploadError(kind, detail ?? `上传失败 (${resp.status})`)
  }
  const body = await resp.json().catch(() => null)
  if (!body?.image_id) throw new UploadError('network', '响应格式异常')
  return {
    id: body.image_id as string,
    description: (body.analysis?.description as string) ?? '',
  }
}
