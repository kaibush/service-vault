export type User = {
  id: number
  username: string
  displayName: string
  role: 'admin' | 'member'
  disabled: boolean
  createdAt: number
  updatedAt: number
  lastLoginAt: number
}

export type AuthStatus = {
  setupRequired: boolean
  authenticated: boolean
  csrfToken: string
  serviceCount: number
  user: User | null
}

export type Service = {
  id: number
  title: string
  url: string
  category: string
  tags: string
  favorite: boolean
  screenshotCount: number
  createdAt: number
  updatedAt: number
}

export type Screenshot = {
  id: number
  serviceId: number
  originalName: string
  mimeType: string
  size: number
  createdAt: number
}

export type ServiceDetail = {
  service: Service
  username: string
  notes: string
  screenshots: Screenshot[]
}

export type Post = {
  id: number
  title: string
  excerpt: string
  tags: string
  createdAt: number
  updatedAt: number
}

export type PostDetail = Post & {
  content: string
}

export type PostInput = {
  title: string
  content: string
  tags: string
}

export type ServiceInput = {
  title: string
  url: string
  category: string
  tags: string
  username: string
  password?: string
  clearPassword: boolean
  notes: string
  favorite: boolean
}

export type StorageSettings = {
  enabled: boolean
  accountId: string
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  publicUrl: string
  prefix: string
  configured: boolean
  accessKeyConfigured: boolean
  secretConfigured: boolean
  maxUploadBytes: number
}

export type UploadedImage = { url: string; name: string; size: number; mimeType: string }
