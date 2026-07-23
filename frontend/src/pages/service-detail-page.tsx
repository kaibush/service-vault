import { ChangeEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Clipboard, Edit3, ExternalLink, Eye, EyeOff, FileImage, ImagePlus, LoaderCircle, LockKeyhole, Star, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { formatBytes, formatDate, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Markdown } from '@/components/markdown'

export function ServiceDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [uploading, setUploading] = useState(false)
  const detail = useQuery({ queryKey: ['service', id], queryFn: () => api.service(id) })

  const reveal = useMutation({
    mutationFn: () => api.credentials(id),
    onSuccess: (value) => { setCredentials(value); setPasswordVisible(true) },
    onError: (error) => toast.error(error.message),
  })
  const favorite = useMutation({
    mutationFn: (value: boolean) => api.favorite(Number(id), value),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['service', id] }); client.invalidateQueries({ queryKey: ['services'] }) },
    onError: (error) => toast.error(error.message),
  })
  const removeScreenshot = useMutation({
    mutationFn: (screenshotID: number) => api.deleteScreenshot(screenshotID),
    onSuccess: () => { toast.success('截图已删除'); client.invalidateQueries({ queryKey: ['service', id] }); client.invalidateQueries({ queryKey: ['services'] }) },
    onError: (error) => toast.error(error.message),
  })

  const copy = async (value: string, label: string) => {
    try { await navigator.clipboard.writeText(value); toast.success(`${label}已复制`) } catch { toast.error('浏览器不允许访问剪贴板') }
  }

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length) return
    setUploading(true)
    let completed = 0
    try {
      for (const file of files) { await api.uploadScreenshot(id, file); completed++ }
      toast.success(`已上传 ${completed} 张截图`)
      await client.invalidateQueries({ queryKey: ['service', id] })
      await client.invalidateQueries({ queryKey: ['services'] })
    } catch (error) {
      toast.error(`${completed ? `已上传 ${completed} 张；` : ''}${error instanceof Error ? error.message : '上传失败'}`)
    } finally { setUploading(false) }
  }

  const removeService = async () => {
    if (!window.confirm('确定永久删除这项服务及其全部截图吗？此操作无法撤销。')) return
    try {
      await api.deleteService(id)
      client.invalidateQueries({ queryKey: ['services'] })
      toast.success('服务已删除')
      navigate('/')
    } catch (error) { toast.error(error instanceof Error ? error.message : '删除失败') }
  }

  if (detail.isLoading) return <div className="grid min-h-72 place-items-center"><LoaderCircle className="h-7 w-7 animate-spin text-primary" /></div>
  if (detail.isError || !detail.data) return <Card><CardContent className="p-8 text-center"><p>服务不存在或暂时无法读取。</p><Button asChild variant="outline" className="mt-4"><Link to="/">返回列表</Link></Button></CardContent></Card>

  const { service, notes, screenshots } = detail.data
  return (
    <>
      <div className="page-header">
        <div className="min-w-0"><Button asChild variant="ghost" size="sm" className="-ml-3 mb-2 gap-2"><Link to="/"><ArrowLeft className="h-4 w-4" />返回列表</Link></Button><div className="flex items-center gap-3"><h1 className="page-title truncate">{service.title}</h1>{service.favorite && <Star className="h-5 w-5 shrink-0 fill-amber-400 text-amber-400" />}</div><p className="page-description">最后更新于 {formatDate(service.updatedAt)}</p></div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" size="icon" title={service.favorite ? '取消收藏' : '收藏'} onClick={() => favorite.mutate(!service.favorite)}><Star className={`h-4 w-4 ${service.favorite ? 'fill-amber-400 text-amber-400' : ''}`} /></Button><Button asChild variant="outline" className="gap-2"><Link to={`/services/${id}/edit`}><Edit3 className="h-4 w-4" />编辑</Link></Button>{service.url && <Button asChild className="gap-2"><a href={service.url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />打开服务</a></Button>}</div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>详细信息</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <InfoRow label="网址">{service.url ? <a className="break-all text-primary hover:underline" href={service.url} target="_blank" rel="noreferrer">{service.url}</a> : <span className="text-muted-foreground">未填写</span>}</InfoRow>
              <InfoRow label="分类"><span>{service.category || '未分类'}</span></InfoRow>
              <InfoRow label="标签"><div className="flex flex-wrap gap-1.5">{splitTags(service.tags).length ? splitTags(service.tags).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>) : <span className="text-muted-foreground">无标签</span>}</div></InfoRow>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>详细备注</CardTitle><CardDescription>按 Markdown 安全渲染，原始 HTML 不执行。</CardDescription></CardHeader>
            <CardContent><Markdown value={notes} /></CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle>服务截图</CardTitle><CardDescription className="mt-1.5">最多 10 张，每张不超过部署配置的上传限制。</CardDescription></div><label className="inline-flex"><input className="sr-only" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple onChange={upload} disabled={uploading || screenshots.length >= 10} /><span className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 aria-disabled:opacity-50">{uploading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}上传截图</span></label></CardHeader>
            <CardContent>
              {screenshots.length === 0 ? <div className="grid min-h-40 place-items-center rounded-lg border border-dashed text-center"><div><FileImage className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-2 text-sm text-muted-foreground">暂时没有截图</p></div></div> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{screenshots.map((screenshot) => <div key={screenshot.id} className="group relative overflow-hidden rounded-lg border bg-muted"><a href={api.screenshotURL(screenshot.id)} target="_blank" rel="noreferrer"><img src={api.screenshotURL(screenshot.id)} alt={screenshot.originalName} loading="lazy" className="aspect-video w-full object-cover transition-transform group-hover:scale-[1.02]" /></a><div className="flex items-center justify-between gap-2 bg-background p-2.5"><div className="min-w-0"><p className="truncate text-xs font-medium" title={screenshot.originalName}>{screenshot.originalName}</p><p className="text-[11px] text-muted-foreground">{formatBytes(screenshot.size)}</p></div><Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" title="删除截图" onClick={() => { if (window.confirm('删除这张截图？')) removeScreenshot.mutate(screenshot.id) }}><Trash2 className="h-4 w-4" /></Button></div></div>)}</div>}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card>
            <CardHeader><div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><LockKeyhole className="h-5 w-5" /></div><CardTitle>登录凭据</CardTitle><CardDescription>凭据仅在点击查看后单独解密返回。</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <Credential icon={UserRound} label="账号" value={credentials?.username ?? '••••••••'} onCopy={credentials ? () => copy(credentials.username, '账号') : undefined} />
              <Credential icon={LockKeyhole} label="密码" value={credentials ? (passwordVisible ? credentials.password : '••••••••') : '••••••••'} onCopy={credentials ? () => copy(credentials.password, '密码') : undefined} action={credentials ? <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setPasswordVisible((value) => !value)}>{passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</Button> : undefined} />
              {!credentials && <Button variant="outline" className="w-full gap-2" onClick={() => reveal.mutate()} disabled={reveal.isPending}>{reveal.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}查看账号和密码</Button>}
            </CardContent>
          </Card>

          <Card className="border-destructive/30"><CardHeader><CardTitle className="text-base text-destructive">危险操作</CardTitle><CardDescription>删除卡片也会删除关联的加密截图。</CardDescription></CardHeader><CardContent><Button variant="destructive" className="w-full gap-2" onClick={removeService}><Trash2 className="h-4 w-4" />删除服务</Button></CardContent></Card>
        </div>
      </div>
    </>
  )
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1.5 border-b pb-4 last:border-0 last:pb-0 sm:grid-cols-[100px_1fr]"><div className="text-sm font-medium text-muted-foreground">{label}</div><div className="min-w-0 text-sm">{children}</div></div>
}

function Credential({ icon: Icon, label, value, onCopy, action }: { icon: typeof UserRound; label: string; value: string; onCopy?: () => void; action?: React.ReactNode }) {
  return <div className="rounded-lg border p-3"><div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5" />{label}</div><div className="flex items-center gap-1"><code className="min-w-0 flex-1 break-all text-sm">{value || '（空）'}</code>{action}{onCopy && <Button variant="ghost" size="icon" className="h-8 w-8" title={`复制${label}`} onClick={onCopy}><Clipboard className="h-4 w-4" /></Button>}</div></div>
}
