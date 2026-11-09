import { ChangeEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Edit3, ExternalLink, Eye, EyeOff, FileImage, ImagePlus, LoaderCircle, LockKeyhole, Paperclip, Star, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { formatBytes, formatDate, formatRelativeTime, hostnameFromUrl, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { Markdown } from '@/components/markdown'
import { ServiceAvatar } from '@/components/service-avatar'
import { TitledCard } from '@/components/titled-card'

export function ServiceDetailPage() {
  const { id = '' } = useParams()
  return <ServiceDetail key={id} id={id} />
}

function ServiceDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)
  const [pendingShot, setPendingShot] = useState<number | null>(null)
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
    onSuccess: () => {
      toast.success('附件关联已移除')
      setPendingShot(null)
      client.invalidateQueries({ queryKey: ['service', id] })
      client.invalidateQueries({ queryKey: ['services'] })
    },
    onError: (error) => toast.error(error.message),
  })

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length) return
    setUploading(true)
    let completed = 0
    try {
      const cfg = await api.storageSettings()
      if (!cfg.configured) { toast.error('请先在「设置 → 图片与附件」连接 R2 存储'); return }
      for (const file of files) {
        await api.uploadScreenshot(id, file)
        completed++
      }
      toast.success(`已上传 ${completed} 个附件`)
      await client.invalidateQueries({ queryKey: ['service', id] })
      await client.invalidateQueries({ queryKey: ['services'] })
    } catch (error) {
      toast.error(`${completed ? `已上传 ${completed} 个附件；` : ''}${error instanceof Error ? error.message : '上传失败'}`)
    } finally {
      setUploading(false)
      await client.invalidateQueries({ queryKey: ['service', id] })
      await client.invalidateQueries({ queryKey: ['services'] })
    }
  }

  const removeService = async () => {
    setDeleting(true)
    try {
      await api.deleteService(id)
      client.invalidateQueries({ queryKey: ['services'] })
      toast.success('服务已删除')
      navigate('/')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setDeleting(false)
    }
  }

  if (detail.isLoading) return <div className="grid min-h-72 place-items-center"><LoaderCircle className="size-7 animate-spin text-primary" /></div>
  if (detail.isError || !detail.data) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p>服务不存在或暂时无法读取。</p>
          <Button asChild variant="outline" className="mt-4"><Link to="/">返回列表</Link></Button>
        </CardContent>
      </Card>
    )
  }

  const { service, notes, screenshots } = detail.data
  const previewShot = screenshots.find((item) => item.id === preview)
  const tags = splitTags(service.tags)

  return (
    <div className="page-shell">
      <div className="page-header">
        <div className="min-w-0">
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 gap-2 text-muted-foreground"><Link to="/"><ArrowLeft className="size-4" />返回列表</Link></Button>
          <div className="flex items-center gap-4">
            <ServiceAvatar title={service.title} url={service.url} size="xl" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="page-title truncate">{service.title}</h1>
                {service.favorite && <Star className="size-5 shrink-0 fill-primary text-primary" />}
              </div>
              <p className="page-description">
                {service.category || '未分类'} · 创建于 {formatRelativeTime(service.createdAt)} · 更新于 {formatDate(service.updatedAt)}
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {service.url ? (
            <Button asChild className="gap-2">
              <a href={service.url} target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" />打开
              </a>
            </Button>
          ) : null}
          <Button variant="outline" size="icon" title={service.favorite ? '取消收藏' : '收藏'} onClick={() => favorite.mutate(!service.favorite)}>
            <Star className={`size-4 ${service.favorite ? 'fill-primary text-primary' : ''}`} />
          </Button>
          <Button asChild variant="outline" className="gap-2"><Link to={`/services/${id}/edit`}><Edit3 className="size-4" />编辑</Link></Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4">
          <TitledCard title="概览" description="访问入口、分类与资料标签。">
            <div className="flex flex-col gap-4">
              <InfoRow label="网址">
                {service.url ? (
                  <span className="flex min-w-0 items-center gap-1">
                    <a className="truncate text-info hover:underline" href={service.url} target="_blank" rel="noreferrer">{hostnameFromUrl(service.url)}</a>
                    <CopyButton value={service.url} label="网址已复制" />
                  </span>
                ) : '未填写'}
              </InfoRow>
              <InfoRow label="分类">{service.category || '未分类'}</InfoRow>
              <InfoRow label="标签">
                {tags.length ? (
                  <div className="flex flex-wrap gap-1.5">{tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div>
                ) : '无'}
              </InfoRow>
            </div>
          </TitledCard>

          <TitledCard title="详细备注" description="使用方法、部署步骤与重要记录。">
            <Markdown value={notes} empty="暂无详细备注。" />
          </TitledCard>

          <TitledCard
            title="截图与附件"
            description="R2 存储，支持任意格式，应用层不限制大小。"
            icon={<FileImage />}
            action={
              <Button asChild size="sm" variant="outline" className="gap-1.5" disabled={uploading}>
                <label className="cursor-pointer">
                  {uploading ? <LoaderCircle className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
                  上传
                  <input type="file" multiple className="hidden" onChange={upload} disabled={uploading} />
                </label>
              </Button>
            }
          >
            {screenshots.length === 0 ? (
              <p className="text-sm text-muted-foreground">还没有附件。上传截图、配置文件或其他服务资料。</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {screenshots.map((screenshot) => (
                  <div key={screenshot.id} className="overflow-hidden rounded-xl border">
                    {screenshot.mimeType.startsWith('image/') ? <button type="button" className="block w-full" onClick={() => setPreview(screenshot.id)}>
                      <img src={api.screenshotURL(screenshot.id)} alt={screenshot.originalName} className="h-36 w-full object-cover" />
                    </button> : <a href={api.screenshotURL(screenshot.id)} target="_blank" rel="noreferrer" className="flex h-36 flex-col items-center justify-center gap-2 bg-muted text-sm text-muted-foreground"><Paperclip className="size-7" /><span>下载附件</span></a>}
                    <div className="flex items-center justify-between gap-2 bg-background p-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium" title={screenshot.originalName}>{screenshot.originalName}</p>
                        <p className="text-xs text-muted-foreground">{formatBytes(screenshot.size)}</p>
                      </div>
                      <Button variant="ghost" size="icon" className="size-8 shrink-0 text-muted-foreground hover:text-destructive" title="移除附件关联" onClick={() => setPendingShot(screenshot.id)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TitledCard>
        </div>

        <div className="flex flex-col gap-6 xl:sticky xl:top-3 xl:self-start">
          <TitledCard title="登录凭据" description="点击查看与复制，密码安全保存。" icon={<LockKeyhole />} iconTone="muted">
            <div className="flex flex-col gap-4">
              <Credential icon={UserRound} label="账号" value={credentials?.username ?? '••••••••'} copyValue={credentials?.username} />
              <Credential
                icon={LockKeyhole}
                label="密码"
                value={credentials ? (passwordVisible ? credentials.password : '••••••••') : '••••••••'}
                copyValue={credentials?.password}
                action={credentials ? (
                  <Button variant="ghost" size="icon" className="size-8" onClick={() => setPasswordVisible((value) => !value)}>
                    {passwordVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                ) : undefined}
              />
              {!credentials && (
                <Button variant="outline" className="w-full gap-2" onClick={() => reveal.mutate()} disabled={reveal.isPending}>
                  {reveal.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Eye className="size-4" />}
                  查看账号和密码
                </Button>
              )}
            </div>
          </TitledCard>
          <TitledCard title="管理服务" description="删除服务资料与附件关联，R2 中的文件继续保留。" icon={<Trash2 />} iconTone="destructive">
            <Button variant="destructive" className="w-full gap-2" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="size-4" />删除服务
            </Button>
          </TitledCard>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="删除这项服务？"
        description="将永久删除服务资料与附件关联。R2 文件仍保留在存储桶中。"
        confirmText="永久删除"
        destructive
        loading={deleting}
        onConfirm={removeService}
      />
      <ConfirmDialog
        open={pendingShot != null}
        onOpenChange={(open) => { if (!open) setPendingShot(null) }}
        title="移除这个附件？"
        description="附件将从服务中移除。R2 文件仍保留在存储桶中。"
        confirmText="删除"
        destructive
        loading={removeScreenshot.isPending}
        onConfirm={() => pendingShot != null && removeScreenshot.mutate(pendingShot)}
      />
      <Dialog open={preview != null} onOpenChange={(open) => { if (!open) setPreview(null) }}>
        <DialogContent className="w-[min(96vw,72rem)] max-w-none overflow-hidden p-0" showCloseButton>
          <DialogTitle className="sr-only">{previewShot?.originalName ?? '截图预览'}</DialogTitle><DialogDescription className="sr-only">查看上传的服务截图。</DialogDescription>
          {previewShot && <img src={api.screenshotURL(previewShot.id)} alt={previewShot.originalName} className="max-h-[80vh] w-full object-contain bg-zinc-950" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 border-b pb-4 last:border-0 last:pb-0 sm:grid-cols-[100px_1fr]">
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  )
}

function Credential({ icon: Icon, label, value, copyValue, action }: { icon: typeof UserRound; label: string; value: string; copyValue?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-3">
      <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-3.5" />{label}</div>
      <div className="flex items-center gap-1">
        <code className="min-w-0 flex-1 break-all text-sm">{value || '（空）'}</code>
        {action}
        {copyValue ? <CopyButton value={copyValue} label={`${label}已复制`} /> : null}
      </div>
    </div>
  )
}
