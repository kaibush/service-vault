import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Copy, ExternalLink, Eye, EyeOff, FileImage, KeyRound, Paperclip, Pencil, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { copyText, formatDate, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { Separator } from '@/components/ui/separator'
import { ServiceAvatar } from '@/components/service-avatar'
import { Markdown } from '@/components/markdown'

export function ServiceDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  return <Sheet open={id !== null} onOpenChange={(open) => { if (!open) onClose() }}><SheetContent className="w-full gap-0 sm:max-w-xl"><SheetHeader className="border-b px-6 py-5"><SheetTitle>服务详情</SheetTitle><SheetDescription>快速查看登录信息、备注与附件。</SheetDescription></SheetHeader>{id !== null && <DrawerBody key={id} id={id} onClose={onClose} />}</SheetContent></Sheet>
}

function DrawerBody({ id, onClose }: { id: number; onClose: () => void }) {
  const [showPassword, setShowPassword] = useState(false)
  const detail = useQuery({ queryKey: ['service', String(id)], queryFn: () => api.service(id) })
  const credentials = useQuery({ queryKey: ['drawer-credentials', id], queryFn: () => api.credentials(id), enabled: showPassword, gcTime: 0, staleTime: 0 })
  if (detail.isLoading) return <div className="flex flex-col gap-5 p-6"><Skeleton className="h-16 w-full" /><Skeleton className="h-52 w-full" /></div>
  if (!detail.data) return <div className="p-6 text-sm text-muted-foreground">{detail.error?.message ?? '无法读取服务'}<Button variant="outline" onClick={() => detail.refetch()} className="mt-4">重试</Button></div>
  const { service, username, notes, screenshots } = detail.data
  const copy = (value: string) => copyText(value).then(() => toast.success('已复制')).catch(() => toast.error('复制失败，请手动复制'))
  return <><div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-6"><div className="mb-6 flex gap-4"><ServiceAvatar title={service.title} url={service.url} size="xl" /><div className="min-w-0"><h2 className="break-words text-xl font-semibold">{service.title}</h2><div className="mt-2 flex flex-wrap gap-1.5"><Badge variant="info">{service.category || '未分类'}</Badge>{splitTags(service.tags).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div></div></div>
    <Tabs defaultValue="overview"><TabsList className="mb-5 w-full"><TabsTrigger value="overview">基本信息</TabsTrigger><TabsTrigger value="notes">详细备注</TabsTrigger><TabsTrigger value="images">附件 {screenshots.length}</TabsTrigger></TabsList>
      <TabsContent value="overview" className="flex flex-col gap-6"><div><p className="mb-2 text-xs font-medium text-muted-foreground">访问地址</p>{service.url ? <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3"><a href={service.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-all text-sm text-primary">{service.url}</a><Button variant="ghost" size="icon" aria-label="复制访问地址" onClick={() => copy(service.url)}><Copy /></Button></div> : <p className="text-sm text-muted-foreground">未添加网址</p>}</div><Separator /><div><div className="mb-3 flex items-center gap-2"><KeyRound className="size-4 text-primary" /><h3 className="text-sm font-semibold">登录凭据</h3><Badge variant="success" className="ml-auto"><ShieldCheck />加密保存</Badge></div><div className="flex flex-col gap-3"><div className="credential-box"><span className="text-xs text-muted-foreground">账号</span><code className="min-w-0 flex-1 break-all text-sm">{username || '未填写'}</code><Button variant="ghost" size="icon" disabled={!username} aria-label="复制账号" onClick={() => copy(username)}><Copy /></Button></div><div className="credential-box"><span className="text-xs text-muted-foreground">密码</span><code className="min-w-0 flex-1 break-all text-sm">{showPassword ? credentials.isFetching ? '正在读取…' : credentials.data?.password || '未填写' : '••••••••••••'}</code><Button variant="ghost" size="icon" aria-label={showPassword ? '隐藏密码' : '显示密码'} onClick={() => setShowPassword((v) => !v)}>{showPassword ? <EyeOff /> : <Eye />}</Button>{showPassword && <Button variant="ghost" size="icon" disabled={!credentials.data?.password} aria-label="复制密码" onClick={() => copy(credentials.data?.password || '')}><Copy /></Button>}</div>{credentials.isError && <p className="text-xs text-destructive">{credentials.error.message}</p>}</div></div><Separator /><dl className="grid grid-cols-2 gap-4 text-xs"><div><dt className="text-muted-foreground">创建时间</dt><dd className="mt-1.5">{formatDate(service.createdAt)}</dd></div><div><dt className="text-muted-foreground">最近更新</dt><dd className="mt-1.5">{formatDate(service.updatedAt)}</dd></div></dl></TabsContent>
      <TabsContent value="notes"><Markdown value={notes} empty="还没有备注，编辑服务记录更多信息。" /></TabsContent>
      <TabsContent value="images">{screenshots.length ? <div className="grid grid-cols-2 gap-3">{screenshots.map((shot) => <a href={api.screenshotURL(shot.id)} target="_blank" rel="noreferrer" key={shot.id} className="overflow-hidden rounded-lg border">{shot.mimeType.startsWith('image/') ? <img src={api.screenshotURL(shot.id)} alt={shot.originalName} className="aspect-video w-full bg-muted object-cover" loading="lazy" /> : <span className="flex aspect-video items-center justify-center bg-muted"><Paperclip className="size-8 text-muted-foreground" /></span>}<p className="truncate p-2 text-xs text-muted-foreground">{shot.originalName}</p></a>)}</div> : <div className="flex flex-col items-center gap-3 py-12 text-sm text-muted-foreground"><FileImage className="size-8" />还没有服务附件<Button variant="outline" asChild><Link to={`/services/${id}`}>前往上传</Link></Button></div>}</TabsContent>
    </Tabs></div><SheetFooter className="flex-row justify-between border-t px-6 py-4"><Button variant="outline" asChild><Link onClick={onClose} to={`/services/${id}`}>完整详情<ArrowUpRight /></Link></Button><div className="flex gap-2"><Button variant="outline" asChild><Link onClick={onClose} to={`/services/${id}/edit`}><Pencil />编辑</Link></Button>{service.url && <Button asChild><a href={service.url} target="_blank" rel="noreferrer"><ExternalLink />打开服务</a></Button>}</div></SheetFooter></>
}
