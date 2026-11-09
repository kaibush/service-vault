import { request } from '@/lib/api'

export type Meta = { id: string; createdAt: number; updatedAt: number }
export type Project = Meta & { name: string; directory: string; notes: string }
export type Provider = Meta & {
  name: string
  baseUrl: string
  model: string
  keyConfigured: boolean
}
export type Account = Meta & {
  projectId: string
  label: string
  username: string
  passwordConfigured: boolean
  notes: string
  url: string
}
export type AccountInput = {
  projectId: string
  label: string
  username: string
  password?: string
  notes: string
  url: string
  createdAt: number
}
export type ImportInput = {
  format: 'csv' | 'json'
  content: string
  commit: boolean
  projectId: string
  skipDuplicates: boolean
}
export type ImportResult = {
  committed: boolean
  imported: number
  skipped: number
  newProjects: number
  accounts: Account[]
}
export type WorkEvent = {
  id: string
  type: string
  text: string
  status: string
}
export type WorkMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  events: WorkEvent[]
}
export type WorkSession = Meta & {
  projectId: string
  providerId: string
  model: string
  title: string
  sandbox: 'read-only' | 'workspace-write'
  threadId: string
  status: string
  error: string
  messages?: WorkMessage[]
}
export const workspaceApi = {
  projects: () => request<{ projects: Project[] }>('/api/projects'),
  saveProject: (
    id: string | undefined,
    body: Pick<Project, 'name' | 'directory' | 'notes'>,
  ) =>
    request<Project>(`/api/projects${id ? `/${id}` : ''}`, {
      method: id ? 'PUT' : 'POST',
      body,
    }),
  deleteProject: (id: string) =>
    request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  accounts: () => request<{ accounts: Account[] }>('/api/accounts'),
  saveAccount: (id: string | undefined, body: AccountInput) =>
    request<Account>(`/api/accounts${id ? `/${id}` : ''}`, {
      method: id ? 'PUT' : 'POST',
      body,
    }),
  deleteAccount: (id: string) =>
    request<void>(`/api/accounts/${id}`, { method: 'DELETE' }),
  revealAccount: (id: string) =>
    request<{ username: string; password: string }>(
      `/api/accounts/${id}/reveal`,
      { method: 'POST' },
    ),
  importAccounts: (body: ImportInput) =>
    request<ImportResult>('/api/accounts/import', { method: 'POST', body }),
  providers: () => request<{ providers: Provider[] }>('/api/providers'),
  saveProvider: (
    id: string | undefined,
    body: { name: string; baseUrl: string; model: string; apiKey: string },
  ) =>
    request<Provider>(`/api/providers${id ? `/${id}` : ''}`, {
      method: id ? 'PUT' : 'POST',
      body,
    }),
  deleteProvider: (id: string) =>
    request<void>(`/api/providers/${id}`, { method: 'DELETE' }),
  testProvider: (id: string) =>
    request<{ models: string[]; message: string }>(
      `/api/providers/${id}/test`,
      { method: 'POST' },
    ),
  runner: () =>
    request<{ available: boolean; roots: string[]; engine: string }>(
      '/api/workbench/runner',
    ),
  directories: (path = '') =>
    request<{ path: string; directories: string[]; roots: string[] }>(
      `/api/workbench/directories?path=${encodeURIComponent(path)}`,
    ),
  sessions: () =>
    request<{ sessions: WorkSession[] }>('/api/workbench/sessions'),
  session: (id: string) =>
    request<WorkSession>(`/api/workbench/sessions/${id}`),
  createSession: (
    body: Pick<WorkSession, 'projectId' | 'providerId' | 'model' | 'sandbox'>,
  ) =>
    request<WorkSession>('/api/workbench/sessions', { method: 'POST', body }),
  send: (id: string, text: string) =>
    request<WorkSession>(`/api/workbench/sessions/${id}/messages`, {
      method: 'POST',
      body: { text },
    }),
  cancel: (id: string) =>
    request<{ message: string }>(`/api/workbench/sessions/${id}/cancel`, {
      method: 'POST',
    }),
  deleteSession: (id: string) =>
    request<void>(`/api/workbench/sessions/${id}`, { method: 'DELETE' }),
}
