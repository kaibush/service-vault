import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Command } from 'cmdk'
import { Boxes, Cloud, KeyRound, NotebookPen, Plus, Search, Star } from 'lucide-react'
import { api } from '@/lib/api'
import { useCurrentUser } from '@/context/current-user'
import { hostnameFromUrl } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { ServiceAvatar } from '@/components/service-avatar'
import { Kbd } from '@/components/ui/kbd'

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const isAdmin = useCurrentUser().role === 'admin'
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query.trim(), 200)
  const services = useQuery({ queryKey: ['services', 'all'], queryFn: () => api.services(), enabled: open })
  const posts = useQuery({ queryKey: debouncedQuery ? ['posts', 'search', debouncedQuery] : ['posts', 'all'], queryFn: () => api.posts(debouncedQuery), enabled: open })

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const go = (path: string) => {
    onOpenChange(false)
    navigate(path)
  }

  const filteredServices = useMemo(() => {
    const items = services.data?.services ?? []
    const q = query.trim().toLowerCase()
    if (!q) return items.slice(0, 8)
    return items.filter((item) => `${item.title} ${item.url} ${item.category} ${item.tags}`.toLowerCase().includes(q)).slice(0, 8)
  }, [query, services.data?.services])

  const filteredPosts = useMemo(() => {
    const items = posts.data?.posts ?? []
    return items.slice(0, 8)
  }, [query, posts.data?.posts])

  const actions = [
    { path: '/services/new', icon: Plus, title: '新增服务', hint: '创建一张服务卡片' },
    { path: '/posts/new', icon: Plus, title: '新增笔记', hint: '打开 Markdown 工作区' },
    { path: '/', icon: Boxes, title: '服务卡片', hint: '返回工作台' },
    { path: '/posts', icon: NotebookPen, title: '笔记', hint: '全部笔记' },
    { path: '/settings?tab=security', icon: KeyRound, title: '安全设置', hint: '修改登录密码' },
    { path: '/settings?tab=storage', icon: Cloud, title: 'R2 图片与附件存储', hint: '配置图床、附件上传与连接验证' },
  ].filter((action) => (isAdmin || action.path !== '/settings?tab=storage') && `${action.title} ${action.hint}`.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="w-[min(92vw,36rem)] gap-0 overflow-hidden rounded-lg p-0">
        <DialogTitle className="sr-only">命令面板</DialogTitle>
        <DialogDescription className="sr-only">搜索服务和笔记正文，或快速打开页面与设置。</DialogDescription>
        <Command label="命令面板" shouldFilter={false} className="flex max-h-[min(72vh,36rem)] flex-col">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 text-muted-foreground" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="搜索服务、笔记，或跳转到页面…"
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <Kbd>ESC</Kbd>
          </div>
          <Command.List className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">没有匹配的结果</Command.Empty>
            {actions.length > 0 && <Command.Group heading="快捷操作" className="px-1 py-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {actions.map(({ path, icon: Icon, title, hint }) => <CommandItem key={path} onSelect={() => go(path)} icon={<Icon className="size-4" />} title={title} hint={hint} />)}
            </Command.Group>}
            {filteredServices.length > 0 && (
              <Command.Group heading="服务" className="px-1 py-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {filteredServices.map((service) => (
                  <Command.Item
                    key={`s-${service.id}`}
                    value={`service-${service.id}-${service.title}`}
                    onSelect={() => go(`/services/${service.id}`)}
                    className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm data-[selected=true]:bg-accent"
                  >
                    <ServiceAvatar title={service.title} url={service.url} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-medium">
                        {service.title}
                        {service.favorite ? <Star className="size-3 fill-primary text-primary" /> : null}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {service.category || '未分类'}{service.url ? ` · ${hostnameFromUrl(service.url)}` : ''}
                      </span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {filteredPosts.length > 0 && (
              <Command.Group heading="笔记" className="px-1 py-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {filteredPosts.map((post) => (
                  <CommandItem
                    key={`p-${post.id}`}
                    onSelect={() => go(`/posts/${post.id}`)}
                    icon={<NotebookPen className="size-4" />}
                    title={post.title}
                    hint={post.excerpt || 'Markdown 笔记'}
                  />
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CommandItem({ onSelect, icon, title, hint }: { onSelect: () => void; icon: ReactNode; title: string; hint?: string }) {
  return (
    <Command.Item
      value={title}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm data-[selected=true]:bg-accent"
    >
      <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {hint ? <span className="block truncate text-xs text-muted-foreground">{hint}</span> : null}
      </span>
    </Command.Item>
  )
}

export function CommandPaletteHint({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="hidden h-8 items-center gap-2 rounded-lg border bg-muted/40 px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted md:inline-flex"
    >
      <Search className="size-3.5" />
      <span>搜索</span>
      <span className="ml-6 flex items-center gap-1">
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </span>
    </button>
  )
}
