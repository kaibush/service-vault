import { FormEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, Copy, ExternalLink, Eye, EyeOff, Image, Layers3, LoaderCircle, Search, Server, Star } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { splitTags } from '@/lib/utils'
import type { Service } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export function DashboardPage() {
  const client = useQueryClient()
  const [draftSearch, setDraftSearch] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const list = useQuery({ queryKey: ['services', search, category], queryFn: () => api.services(search, category) })
  const favorite = useMutation({
    mutationFn: ({ id, value }: { id: number; value: boolean }) => api.favorite(id, value),
    onSuccess: () => client.invalidateQueries({ queryKey: ['services'] }),
    onError: (error) => toast.error(error.message),
  })

  const services = list.data?.services ?? []
  const favoriteCount = services.filter((service) => service.favorite).length
  const submitSearch = (event: FormEvent) => { event.preventDefault(); setSearch(draftSearch.trim()) }

  return (
    <>
      <div className="page-header">
        <div><h1 className="page-title">服务卡片</h1><p className="page-description">集中保存服务入口、凭据、说明和截图。</p></div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard icon={Server} label="当前结果" value={services.length} />
        <StatCard icon={Star} label="已收藏" value={favoriteCount} />
        <StatCard icon={Layers3} label="全部分类" value={list.data?.categories?.length ?? 0} />
      </div>

      <Card className="mb-6">
        <CardContent className="p-4">
          <form onSubmit={submitSearch} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="搜索名称、网址、分类或标签……" /></div>
            <select aria-label="筛选分类" className="h-10 rounded-md border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">所有分类</option>
              {(list.data?.categories ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <Button type="submit">搜索</Button>
          </form>
        </CardContent>
      </Card>

      {list.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((item) => <div key={item} className="h-64 animate-pulse rounded-xl border bg-muted" />)}</div>
      ) : services.length === 0 ? (
        <Card className="border-dashed"><CardContent className="flex min-h-72 flex-col items-center justify-center text-center"><div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted"><Server className="h-7 w-7 text-muted-foreground" /></div><h2 className="font-semibold">还没有匹配的服务</h2><p className="mt-1 max-w-sm text-sm text-muted-foreground">点击右上角的“新增服务”添加第一张卡片，或清除搜索与分类筛选。</p></CardContent></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {services.map((service) => (
            <ServiceCard
              key={service.id}
              service={service}
              onToggleFavorite={() => favorite.mutate({ id: service.id, value: !service.favorite })}
              favoritePending={favorite.isPending}
            />
          ))}
        </div>
      )}
    </>
  )
}

function ServiceCard({ service, onToggleFavorite, favoritePending }: { service: Service; onToggleFavorite: () => void; favoritePending: boolean }) {
  const [revealed, setRevealed] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const credentials = useQuery({
    queryKey: ['credentials', service.id],
    queryFn: () => api.credentials(service.id),
    enabled: revealed,
    staleTime: 0,
    gcTime: 0,
  })

  const toggleReveal = () => {
    if (revealed) {
      setRevealed(false)
      setShowPassword(false)
    } else {
      setRevealed(true)
    }
  }

  return (
    <Card className="group flex min-h-56 flex-col transition-all hover:-translate-y-0.5 hover:shadow-soft">
      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Server className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1"><CardTitle className="truncate text-base"><Link className="hover:text-primary" to={`/services/${service.id}`}>{service.title}</Link></CardTitle><p className="mt-1 truncate text-xs text-muted-foreground">{service.category || '未分类'}</p></div>
          <Button type="button" variant="ghost" size="icon" className="h-9 w-9" title={service.favorite ? '取消收藏' : '收藏'} disabled={favoritePending} onClick={onToggleFavorite}><Star className={`h-4 w-4 ${service.favorite ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'}`} /></Button>
        </div>
      </CardHeader>
      <CardContent className="flex-1 space-y-4">
        {service.url ? <a className="flex items-center gap-2 truncate text-sm text-primary hover:underline" href={service.url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4 shrink-0" /><span className="truncate">{service.url}</span></a> : <p className="text-sm text-muted-foreground">未填写网址</p>}

        <div className="rounded-lg border bg-muted/30 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">账号与密码</span>
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={toggleReveal}>
              {credentials.isFetching ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealed ? '隐藏' : '显示'}
            </Button>
          </div>
          {revealed && (
            credentials.isError ? (
              <p className="mt-2 text-xs text-destructive">{credentials.error instanceof Error ? credentials.error.message : '读取失败'}</p>
            ) : credentials.data ? (
              <div className="mt-2 space-y-2">
                <CredentialRow label="账号" value={credentials.data.username} />
                <CredentialRow label="密码" value={credentials.data.password} secret hidden={!showPassword} onToggleHidden={() => setShowPassword((value) => !value)} />
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">正在解密……</p>
            )
          )}
        </div>

        <div className="flex min-h-6 flex-wrap gap-1.5">{splitTags(service.tags).slice(0, 5).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div>
      </CardContent>
      <CardFooter className="justify-between border-t px-6 py-3 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><Image className="h-3.5 w-3.5" />{service.screenshotCount} 张截图</span><Link className="font-medium text-foreground hover:text-primary" to={`/services/${service.id}`}>查看详情</Link></CardFooter>
    </Card>
  )
}

function CredentialRow({ label, value, secret, hidden, onToggleHidden }: { label: string; value: string; secret?: boolean; hidden?: boolean; onToggleHidden?: () => void }) {
  const [copied, setCopied] = useState(false)
  const empty = value === ''

  const copy = async () => {
    if (empty) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('复制失败，请手动选择')
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span className="w-8 shrink-0 text-xs text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 font-mono text-xs">{empty ? '（空）' : secret && hidden ? '••••••••' : value}</code>
      {secret && (
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" title={hidden ? '显示密码' : '隐藏密码'} onClick={onToggleHidden}>
          {hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </Button>
      )}
      <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" title="复制" disabled={empty} onClick={copy}>
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
    </div>
  )
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Server; label: string; value: number }) {
  return <Card><CardContent className="flex items-center gap-4 p-5"><div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="h-5 w-5" /></div><div><p className="text-2xl font-bold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div></CardContent></Card>
}
