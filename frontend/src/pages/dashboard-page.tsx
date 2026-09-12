import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Clock, ExternalLink, Eye, EyeOff, Image, LayoutGrid, List, LoaderCircle, Search, Server, Star } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn, formatDate, formatRelativeTime, hostnameFromUrl, splitTags } from '@/lib/utils'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import type { Service } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { ServiceAvatar } from '@/components/service-avatar'
import { CopyButton } from '@/components/copy-button'

type ViewMode = 'grid' | 'list'

function readView(): ViewMode {
  try {
    return localStorage.getItem('sv-dashboard-view') === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

export function DashboardPage() {
  const client = useQueryClient()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [view, setView] = useState<ViewMode>(readView)
  const debouncedSearch = useDebouncedValue(search, 220)
  const list = useQuery({
    queryKey: ['services', debouncedSearch, category],
    queryFn: () => api.services(debouncedSearch, category === 'all' ? '' : category),
  })
  const favorite = useMutation({
    mutationFn: ({ id, value }: { id: number; value: boolean }) => api.favorite(id, value),
    onSuccess: () => client.invalidateQueries({ queryKey: ['services'] }),
    onError: (error) => toast.error(error.message),
  })

  const services = useMemo(() => {
    const items = list.data?.services ?? []
    const next = onlyFavorites ? items.filter((item) => item.favorite) : items
    return [...next].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt || b.id - a.id)
  }, [list.data?.services, onlyFavorites])
  const favoriteCount = (list.data?.services ?? []).filter((service) => service.favorite).length

  const setViewMode = (mode: ViewMode) => {
    setView(mode)
    try {
      localStorage.setItem('sv-dashboard-view', mode)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="page-shell">
      <PageHeader
        title="服务"
        description="收藏置顶，其余按创建时间从新到旧。"
        actions={
          <Button asChild>
            <Link to="/services/new">新增服务</Link>
          </Button>
        }
      />

      <div className="mb-3 overflow-hidden rounded-xl border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="grid grid-cols-3 divide-x">
          <Metric label="当前结果" value={services.length} />
          <Metric label="已收藏" value={favoriteCount} />
          <Metric label="分类" value={list.data?.categories?.length ?? 0} />
        </div>
      </div>

      <div className="mb-3 space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索名称、网址、分类或标签"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant={onlyFavorites ? 'default' : 'outline'} className="gap-1" onClick={() => setOnlyFavorites((value) => !value)}>
              <Star className={cn('size-3.5', onlyFavorites && 'fill-current')} />
              收藏
            </Button>
            <div className="inline-flex items-center rounded-lg border bg-card p-0.5">
              <Button size="sm" variant={view === 'grid' ? 'secondary' : 'ghost'} className="h-7 px-2" onClick={() => setViewMode('grid')}>
                <LayoutGrid className="size-3.5" />
                <span className="sr-only">卡片视图</span>
              </Button>
              <Button size="sm" variant={view === 'list' ? 'secondary' : 'ghost'} className="h-7 px-2" onClick={() => setViewMode('list')}>
                <List className="size-3.5" />
                <span className="sr-only">列表视图</span>
              </Button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <FilterChip active={category === 'all'} onClick={() => setCategory('all')}>全部</FilterChip>
          {(list.data?.categories ?? []).map((item) => (
            <FilterChip key={item} active={category === item} onClick={() => setCategory(category === item ? 'all' : item)}>
              {item}
            </FilterChip>
          ))}
        </div>
      </div>

      {list.isLoading ? (
        <div className={cn(view === 'grid' ? 'vault-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-2')}>
          {[1, 2, 3, 4, 5, 6].map((item) => (
            <Skeleton key={item} className={view === 'grid' ? 'h-52 rounded-xl' : 'h-16 rounded-xl'} />
          ))}
        </div>
      ) : services.length === 0 ? (
        <EmptyState
          icon={<Server className="size-5" />}
          title="还没有匹配的服务"
          description="点右上角新增一张卡片，或清除搜索与筛选。"
          action={<Button asChild><Link to="/services/new">新增服务</Link></Button>}
        />
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-xl border bg-card shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="hidden items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground sm:flex">
            <span className="w-8" />
            <span className="min-w-0 flex-1">服务</span>
            <span className="w-24">分类</span>
            <span className="w-20 text-right">创建时间</span>
            <span className="w-14 text-right">截图</span>
            <span className="w-16 text-right">操作</span>
          </div>
          {services.map((service, index) => (
            <ServiceRow
              key={service.id}
              service={service}
              index={index}
              onToggleFavorite={() => favorite.mutate({ id: service.id, value: !service.favorite })}
              favoritePending={favorite.isPending}
            />
          ))}
        </div>
      ) : (
        <div className="vault-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {services.map((service, index) => (
            <ServiceCard
              key={service.id}
              service={service}
              index={index}
              onToggleFavorite={() => favorite.mutate({ id: service.id, value: !service.favorite })}
              favoritePending={favorite.isPending}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="px-3 py-2.5 sm:px-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{value}</p>
    </div>
  )
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-md border px-2 py-0.5 text-xs font-medium transition-colors duration-150',
        active ? 'border-primary/30 bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:border-primary/20 hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

function ServiceCard({
  service,
  index,
  onToggleFavorite,
  favoritePending,
}: {
  service: Service
  index: number
  onToggleFavorite: () => void
  favoritePending: boolean
}) {
  const [revealed, setRevealed] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const credentials = useQuery({
    queryKey: ['credentials', service.id],
    queryFn: () => api.credentials(service.id),
    enabled: revealed,
    staleTime: 0,
    gcTime: 0,
  })
  const tags = useMemo(() => splitTags(service.tags).slice(0, 4), [service.tags])
  const host = service.url ? hostnameFromUrl(service.url) : ''

  return (
    <article
      className="vault-card vault-enter group relative flex h-full flex-col"
      style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
    >
      <Link to={`/services/${service.id}`} className="absolute inset-0 z-10" aria-label={service.title} />
      <div className="pointer-events-none relative z-20 flex items-start gap-2.5 px-3.5 pt-3.5">
        <ServiceAvatar title={service.title} url={service.url} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h2 className="min-w-0 truncate text-base font-semibold tracking-tight group-hover:text-primary">{service.title}</h2>
            {service.favorite ? (
              <span className="mt-0.5 inline-flex shrink-0 items-center rounded border px-1.5 py-px text-xs font-medium text-muted-foreground">收藏</span>
            ) : null}
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {service.category || '未分类'}
            {host ? ` · ${host}` : ''}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground" title={formatDate(service.createdAt)}>
            <Clock className="size-3 shrink-0" />
            {formatRelativeTime(service.createdAt)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="pointer-events-auto size-7"
          title={service.favorite ? '取消收藏' : '收藏'}
          disabled={favoritePending}
          onClick={onToggleFavorite}
        >
          <Star className={cn('size-3.5', service.favorite ? 'fill-primary text-primary' : 'text-muted-foreground')} />
        </Button>
      </div>

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col gap-2.5 px-3.5 pt-3 pb-3">
        {service.url ? (
          <div className="pointer-events-auto flex items-center gap-1">
            <a
              className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm text-primary hover:underline"
              href={service.url}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink className="size-3.5 shrink-0" />
              <span className="truncate">{host || service.url}</span>
            </a>
            <CopyButton value={service.url} label="网址已复制" />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">未填写网址</p>
        )}

        <div className="pointer-events-auto rounded-lg bg-muted/45 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">账号与密码</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-1.5 text-xs"
              onClick={() => {
                if (revealed) {
                  setRevealed(false)
                  setShowPassword(false)
                } else {
                  setRevealed(true)
                }
              }}
            >
              {credentials.isFetching ? <LoaderCircle className="size-3 animate-spin" /> : revealed ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
              {revealed ? '隐藏' : '显示'}
            </Button>
          </div>
          {revealed ? (
            credentials.isError ? (
              <p className="mt-2 text-xs text-destructive">{credentials.error instanceof Error ? credentials.error.message : '读取失败'}</p>
            ) : credentials.data ? (
              <div className="mt-2 space-y-1.5">
                <CredentialRow label="账号" value={credentials.data.username} />
                <CredentialRow label="密码" value={credentials.data.password} secret hidden={!showPassword} onToggleHidden={() => setShowPassword((value) => !value)} />
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">正在解密……</p>
            )
          ) : null}
        </div>

        {tags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}
          </div>
        ) : null}
      </div>

      <div className="pointer-events-none relative z-20 mt-auto flex items-center justify-between gap-3 border-t px-3.5 py-2.5 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1">
          <Image className="size-3 shrink-0" />
          {service.screenshotCount} 张截图
        </span>
        <span className="shrink-0 font-medium text-foreground group-hover:text-primary">详情</span>
      </div>
    </article>
  )
}

function ServiceRow({
  service,
  index,
  onToggleFavorite,
  favoritePending,
}: {
  service: Service
  index: number
  onToggleFavorite: () => void
  favoritePending: boolean
}) {
  const host = service.url ? hostnameFromUrl(service.url) : '未填写网址'
  return (
    <div
      className="vault-row vault-enter group relative"
      style={{ animationDelay: `${Math.min(index, 10) * 20}ms` }}
    >
      <Link to={`/services/${service.id}`} className="absolute inset-0 z-10" aria-label={service.title} />
      <ServiceAvatar title={service.title} url={service.url} className="pointer-events-none relative z-20" />
      <div className="pointer-events-none relative z-20 min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-base font-medium group-hover:text-primary">{service.title}</span>
          {service.favorite ? <Star className="size-3 shrink-0 fill-primary text-primary" /> : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">{host}</p>
      </div>
      <span className="pointer-events-none relative z-20 hidden w-24 truncate text-xs text-muted-foreground sm:block">{service.category || '未分类'}</span>
      <span className="pointer-events-none relative z-20 hidden w-24 text-right text-xs text-muted-foreground sm:block" title={formatDate(service.createdAt)}>
        {formatRelativeTime(service.createdAt)}
      </span>
      <span className="pointer-events-none relative z-20 hidden w-14 items-center justify-end gap-1 text-xs text-muted-foreground md:flex">
        <Image className="size-3.5" />
        {service.screenshotCount}
      </span>
      <div className="pointer-events-auto relative z-20 flex w-16 items-center justify-end gap-0.5">
        {service.url ? (
          <Button asChild variant="ghost" size="icon" className="size-7">
            <a href={service.url} target="_blank" rel="noreferrer" title="打开网址"><ExternalLink className="size-3.5" /></a>
          </Button>
        ) : <span className="size-7" />}
        <Button type="button" variant="ghost" size="icon" className="size-7" title={service.favorite ? '取消收藏' : '收藏'} disabled={favoritePending} onClick={onToggleFavorite}>
          <Star className={cn('size-3.5', service.favorite ? 'fill-primary text-primary' : 'text-muted-foreground')} />
        </Button>
      </div>
    </div>
  )
}

function CredentialRow({ label, value, secret, hidden, onToggleHidden }: { label: string; value: string; secret?: boolean; hidden?: boolean; onToggleHidden?: () => void }) {
  const empty = value === ''
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-8 shrink-0 text-xs text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded-md bg-background px-1.5 py-1 font-mono text-xs">{empty ? '（空）' : secret && hidden ? '••••••••' : value}</code>
      {secret && (
        <Button type="button" variant="ghost" size="icon" className="size-6 shrink-0" title={hidden ? '显示密码' : '隐藏密码'} onClick={onToggleHidden}>
          {hidden ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
        </Button>
      )}
      <CopyButton value={value} label={`${label}已复制`} disabled={empty} />
    </div>
  )
}
