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
    const detail = (await resp.json().catch(() => null))?.detail as string | undefined
    const kind: UploadErrorKind =
      resp.status === 503 ? 'analysis' : resp.status === 422 ? 'invalid' : 'network'
    throw new UploadError(kind, detail ?? `上传失败 (${resp.status})`)
  }
  const body = await resp.json()
  return {
    id: body.image_id as string,
    description: (body.analysis?.description as string) ?? '',
  }
}
