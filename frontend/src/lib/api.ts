import type { AuthStatus, Post, PostDetail, PostInput, Screenshot, Service, ServiceDetail, ServiceInput } from '@/types'

let csrfToken = ''

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function setCSRF(value: string) {
  csrfToken = value
}

type RequestOptions = Omit<RequestInit, 'body'> & { body?: unknown }

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers)
  const method = (options.method ?? 'GET').toUpperCase()
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken)
  }
  const response = await fetch(path, {
    ...options,
    method,
    body,
    headers,
    credentials: 'same-origin',
  })
  if (response.status === 204) return undefined as T
  const contentType = response.headers.get('content-type') ?? ''
  const payload = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('vault:unauthorized'))
    throw new ApiError(response.status, payload?.error ?? `请求失败（${response.status}）`)
  }
  return payload as T
}

export const api = {
  status: () => request<AuthStatus>('/api/auth/status'),
  setup: (body: { setupToken: string; password: string; confirmPassword: string }) =>
    request<{ authenticated: true; csrfToken: string }>('/api/setup', { method: 'POST', body }),
  login: (password: string) =>
    request<{ authenticated: true; csrfToken: string }>('/api/login', { method: 'POST', body: { password } }),
  logout: () => request<{ authenticated: false; csrfToken: string }>('/api/logout', { method: 'POST' }),
  services: (query = '', category = '') => {
    const params = new URLSearchParams()
    if (query) params.set('q', query)
    if (category) params.set('category', category)
    const suffix = params.size ? `?${params}` : ''
    return request<{ services: Service[]; categories: string[] }>(`/api/services${suffix}`)
  },
  service: (id: number | string) => request<ServiceDetail>(`/api/services/${id}`),
  createService: (body: ServiceInput) => request<ServiceDetail>('/api/services', { method: 'POST', body }),
  updateService: (id: number | string, body: ServiceInput) => request<ServiceDetail>(`/api/services/${id}`, { method: 'PUT', body }),
  deleteService: (id: number | string) => request<void>(`/api/services/${id}`, { method: 'DELETE' }),
  favorite: (id: number, favorite: boolean) => request<Service>(`/api/services/${id}/favorite`, { method: 'POST', body: { favorite } }),
  credentials: (id: number | string) => request<{ username: string; password: string }>(`/api/services/${id}/credentials`, { method: 'POST' }),
  uploadScreenshot: (id: number | string, file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<Screenshot>(`/api/services/${id}/screenshots`, { method: 'POST', body })
  },
  deleteScreenshot: (id: number) => request<void>(`/api/screenshots/${id}`, { method: 'DELETE' }),
  screenshotURL: (id: number) => `/api/screenshots/${id}/content`,
  changePassword: (body: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
    request<{ message: string; csrfToken: string }>('/api/security/password', { method: 'POST', body }),
  posts: (query = '') => {
    const suffix = query ? `?q=${encodeURIComponent(query)}` : ''
    return request<{ posts: Post[] }>(`/api/posts${suffix}`)
  },
  post: (id: number | string) => request<PostDetail>(`/api/posts/${id}`),
  createPost: (body: PostInput) => request<PostDetail>('/api/posts', { method: 'POST', body }),
  updatePost: (id: number | string, body: PostInput) => request<PostDetail>(`/api/posts/${id}`, { method: 'PUT', body }),
  deletePost: (id: number | string) => request<void>(`/api/posts/${id}`, { method: 'DELETE' }),
}
