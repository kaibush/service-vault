import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function splitTags(value: string) {
  return [...new Set(value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))]
}

export function formatDate(unixSeconds: number) {
  if (!unixSeconds) return '未知时间'
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(unixSeconds * 1000))
}

export function formatRelativeTime(unixSeconds: number) {
  if (!unixSeconds) return '未知时间'
  const delta = Math.round(Date.now() / 1000 - unixSeconds)
  if (delta < 45) return '刚刚'
  if (delta < 3600) return `${Math.max(1, Math.round(delta / 60))} 分钟前`
  if (delta < 86400) return `${Math.round(delta / 3600)} 小时前`
  if (delta < 86400 * 30) return `${Math.round(delta / 86400)} 天前`
  return formatDate(unixSeconds)
}

export function formatCreatedDate(unixSeconds: number) {
  if (!unixSeconds) return '未知时间'
  const date = new Date(unixSeconds * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function formatBytes(value: number) {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / 1024 / 1024).toFixed(1)} MiB`
}

export function hostnameFromUrl(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function originFromUrl(url: string) {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

export function initialsFromTitle(title: string) {
  const parts = title.trim().split(/[\s/_-]+/).filter(Boolean)
  if (parts.length === 0) return 'SV'
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase()
  return `${Array.from(parts[0])[0] ?? ''}${Array.from(parts[1])[0] ?? ''}`.toUpperCase()
}

export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return }
  const input = document.createElement('textarea')
  input.value = value
  input.style.position = 'fixed'
  input.style.opacity = '0'
  document.body.appendChild(input)
  input.select()
  const copied = document.execCommand('copy')
  input.remove()
  if (!copied) throw new Error('复制失败')
}

export function isModifiedClick(event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; button: number }) {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1
}
