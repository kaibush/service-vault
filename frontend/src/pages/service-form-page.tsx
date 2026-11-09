import { useEffect, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Boxes, Globe, KeyRound, LoaderCircle, Paperclip, Save, ShieldCheck, Star, WandSparkles, X } from 'lucide-react'
import { z } from 'zod'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/field'
import { MarkdownEditor } from '@/components/markdown'
import { PasswordInput } from '@/components/password-input'
import { TitledCard } from '@/components/titled-card'
import { FieldGroup } from '@/components/ui/field'
import { Badge } from '@/components/ui/badge'
import { ServiceAvatar } from '@/components/service-avatar'
import { formatBytes, hostnameFromUrl, splitTags } from '@/lib/utils'

const textField = (max: number, tooLong: string, empty?: string) =>
  z.preprocess(
    (value) => (value == null ? '' : String(value)),
    empty ? z.string().trim().min(1, empty).max(max, tooLong) : z.string().trim().max(max, tooLong),
  )

const schema = z.object({
  title: textField(120, '最多 120 个字符', '请输入服务名称'),
  url: textField(2048, '网址过长').refine((value) => !value || /^https?:\/\//i.test(value), '请输入完整的 http:// 或 https:// 地址'),
  category: textField(80, '最多 80 个字符'),
  tags: textField(500, '标签内容过长'),
  username: textField(4096, '账号内容过长'),
  password: z.string().max(16384, '密码内容过长'),
  clearPassword: z.boolean(),
  notes: textField(256 * 1024, '详细备注最多 256 KiB'),
  favorite: z.boolean(),
})

type FormValues = {
  title: string
  url: string
  category: string
  tags: string
  username: string
  password: string
  clearPassword: boolean
  notes: string
  favorite: boolean
}
const defaults: FormValues = { title: '', url: '', category: '', tags: '', username: '', password: '', clearPassword: false, notes: '', favorite: false }

export function ServiceFormPage() {
  const { id } = useParams()
  return <ServiceForm key={id ?? 'new'} id={id} />
}

function ServiceForm({ id }: { id?: string }) {
  const editing = Boolean(id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const [attachments, setAttachments] = useState<File[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const detail = useQuery({ queryKey: ['service', id], queryFn: () => api.service(id!), enabled: editing })
  const categories = useQuery({ queryKey: ['service-categories'], queryFn: () => api.services() })
  const storage = useQuery({ queryKey: ['storage-settings'], queryFn: api.storageSettings })
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
    shouldUnregister: false,
    criteriaMode: 'firstError',
  })

  useEffect(() => {
    if (detail.data) {
      form.reset({
        title: detail.data.service.title,
        url: detail.data.service.url,
        category: detail.data.service.category,
        tags: detail.data.service.tags,
        username: detail.data.username,
        password: '',
        clearPassword: false,
        notes: detail.data.notes,
        favorite: detail.data.service.favorite,
      })
    }
  }, [detail.data, form])

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = { ...values, password: values.password || undefined }
      const result = editing ? await api.updateService(id!, payload) : await api.createService(payload)
      let completed = 0
      for (const file of attachments) {
        try { await api.uploadScreenshot(result.service.id, file); completed++ } catch (error) { toast.error(`${file.name}：${error instanceof Error ? error.message : '附件上传失败'}`) }
      }
      if (completed) toast.success(`已上传 ${completed} 个附件`)
      return result
    },
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ['services'] })
      client.invalidateQueries({ queryKey: ['service-categories'] })
      client.setQueryData(['service', String(result.service.id)], result)
      client.invalidateQueries({ queryKey: ['service', String(result.service.id)] })
      toast.success(editing ? '服务已保存' : '服务已创建')
      navigate(`/services/${result.service.id}`)
    },
    onError: (error) => toast.error(error.message),
  })

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (!form.formState.isDirty && !attachments.length) return; event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [form.formState.isDirty, attachments.length])
  const values = form.watch()
  function generatePassword() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*'
    const random = crypto.getRandomValues(new Uint8Array(20))
    form.setValue('password', 'Aa9!' + Array.from(random, (value) => alphabet[value % alphabet.length]).join(''), { shouldDirty: true, shouldValidate: true })
    toast.success('已生成 24 位随机密码')
  }
  const queueFiles = (files: File[]) => {
    if (!storage.data?.configured) { toast.error('请先在「设置 → 图片与附件」连接 R2 存储'); return }
    setAttachments((old) => [...old, ...files])
  }

  if (editing && detail.isLoading) return <div className="grid min-h-72 place-items-center"><LoaderCircle className="size-7 animate-spin text-primary" /></div>
  if (editing && detail.isError) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p>无法读取服务。</p>
          <Button asChild variant="outline" className="mt-4"><Link to="/">返回列表</Link></Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 gap-2"><Link to={editing ? `/services/${id}` : '/'}><ArrowLeft className="size-4" />返回</Link></Button>
          <h1 className="page-title">{editing ? '编辑服务' : '新增服务'}</h1>
          <p className="page-description">把服务入口、登录信息和使用经验整理在一起。</p>
        </div>
      </div>

      <form id="service-form" noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <TitledCard title="基本信息" icon={<Globe />} description="给服务一个清晰的名称，设置访问入口与分类。">
            <FieldGroup className="grid gap-5 sm:grid-cols-2">
              <Field label="服务名称 *" htmlFor="title" error={form.formState.errors.title?.message} className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="title"
                  render={({ field, fieldState }) => (
                    <Input {...field} id="title" value={field.value ?? ''} placeholder="例如：Portainer、GitHub 或我的云服务器" autoFocus aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
              <Field label="服务网址" htmlFor="url" error={form.formState.errors.url?.message} className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="url"
                  render={({ field, fieldState }) => (
                    <Input {...field} id="url" value={field.value ?? ''} type="text" inputMode="url" autoComplete="url" placeholder="https://portainer.example.com" aria-invalid={fieldState.invalid} onBlur={() => { const value = field.value.trim(); if (value && !/^https?:\/\//i.test(value)) field.onChange(`https://${value}`); field.onBlur() }} />
                  )}
                />
              </Field>
              <Field label="分类" htmlFor="category" error={form.formState.errors.category?.message}>
                <Controller
                  control={form.control}
                  name="category"
                  render={({ field, fieldState }) => (
                    <Input {...field} id="category" value={field.value ?? ''} list="category-list" placeholder="选择已有分类，或创建一个" aria-invalid={fieldState.invalid} />
                  )}
                />
                <datalist id="category-list">{categories.data?.categories.map((item) => <option key={item} value={item} />)}</datalist>
              </Field>
              <Field label="标签" htmlFor="tags" error={form.formState.errors.tags?.message} hint="使用中英文逗号分隔。">
                <Controller
                  control={form.control}
                  name="tags"
                  render={({ field, fieldState }) => (
                    <Input {...field} id="tags" value={field.value ?? ''} placeholder="Docker, 管理, VPS" aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
            </FieldGroup>
          </TitledCard>

          <TitledCard title="登录凭据" icon={<KeyRound />} description="安全保存账号与密码，需要时一键查看和复制。" action={<Badge variant="success"><ShieldCheck />加密保存</Badge>}>
            <FieldGroup className="grid gap-5 sm:grid-cols-2">
              <Field label="账号" htmlFor="username" error={form.formState.errors.username?.message}>
                <Controller
                  control={form.control}
                  name="username"
                  render={({ field, fieldState }) => (
                    <Input {...field} id="username" value={field.value ?? ''} autoComplete="off" placeholder="admin@example.com" aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
              <Field label={editing ? '新密码' : '密码'} htmlFor="password" error={form.formState.errors.password?.message}>
                <Controller
                  control={form.control}
                  name="password"
                  render={({ field, fieldState }) => (
                    <PasswordInput {...field} id="password" value={field.value ?? ''} autoComplete="new-password" placeholder={editing ? '留空则保持原密码' : '服务登录密码'} aria-invalid={fieldState.invalid} />
                  )}
                />
                <Button type="button" variant="ghost" size="sm" className="self-start" onClick={generatePassword}><WandSparkles />生成随机密码</Button>
              </Field>
              {editing && (
                <div className="flex items-center justify-between rounded-xl border p-4 sm:col-span-2">
                  <div>
                    <Label htmlFor="clear-password">清空已保存的密码</Label>
                    <p className="mt-1 text-xs text-muted-foreground">开启后保存将删除该服务原密码。</p>
                  </div>
                  <Controller control={form.control} name="clearPassword" render={({ field }) => <Switch id="clear-password" checked={field.value} onCheckedChange={field.onChange} />} />
                </div>
              )}
            </FieldGroup>
          </TitledCard>

          <TitledCard title="详细备注" icon={<Boxes />} description="记录部署步骤、续费时间与注意事项，支持 Markdown 和 R2 附件。">
            <Controller
              control={form.control}
              name="notes"
              render={({ field }) => (
                <MarkdownEditor value={field.value} onChange={field.onChange} height="420px" placeholder="记录部署命令、注意事项、续费信息等……" />
              )}
            />
            {form.formState.errors.notes && <p className="field-error mt-2">{form.formState.errors.notes.message}</p>}
          </TitledCard>
          <TitledCard title="截图与附件" icon={<Paperclip />} description="添加截图、配置文件或其他资料，保存服务时一起上传到 R2。"><div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); queueFiles(Array.from(e.dataTransfer.files)) }}><Button type="button" variant="outline" className="h-auto w-full flex-col gap-2 border-dashed py-8" onClick={() => fileInput.current?.click()}><Paperclip /><span>点击选择，或将文件拖到这里</span><span className="text-xs font-normal text-muted-foreground">任意格式 · 不限大小 · R2 存储</span></Button><input type="file" multiple className="hidden" ref={fileInput} aria-label="选择服务附件" onChange={(e) => { queueFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />{attachments.length > 0 && <div className="mt-3 flex flex-col gap-2">{attachments.map((file, index) => <div className="attachment-row" key={`${file.name}-${index}`}><Paperclip className="size-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate text-sm">{file.name}</span><span className="text-xs text-muted-foreground">{formatBytes(file.size)}</span><Button type="button" variant="ghost" size="icon" aria-label={`移除 ${file.name}`} onClick={() => setAttachments((old) => old.filter((_, i) => i !== index))}><X /></Button></div>)}</div>}</div></TitledCard>
        </div>

        <div className="flex flex-col gap-5 xl:sticky xl:top-3 xl:self-start">
          <TitledCard title="卡片预览" description="服务保存后会以这样的方式显示。"><div className="flex items-center gap-3"><ServiceAvatar title={values.title || '新服务'} url={values.url} size="lg" /><div className="min-w-0"><p className="truncate text-base font-semibold">{values.title || '你的服务名称'}</p><p className="mt-1 truncate text-xs text-muted-foreground">{values.url ? hostnameFromUrl(values.url) : '等待添加访问地址'}</p></div></div><div className="mt-4 flex flex-wrap gap-1.5"><Badge variant="info">{values.category || '未分类'}</Badge>{splitTags(values.tags).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div></TitledCard>
          <TitledCard title="保存设置">
            <FieldGroup>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Star className="size-4 text-muted-foreground" />
                  <div>
                    <Label htmlFor="favorite">收藏服务</Label>
                    <p className="mt-1 text-xs text-muted-foreground">收藏后优先显示</p>
                  </div>
                </div>
                <Controller control={form.control} name="favorite" render={({ field }) => <Switch id="favorite" checked={field.value} onCheckedChange={field.onChange} />} />
              </div>
              <Button type="submit" className="w-full gap-2" disabled={mutation.isPending}>
                {mutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                {editing ? '保存修改' : '创建服务'}
              </Button>
              <Button type="button" variant="outline" className="w-full" onClick={() => navigate(editing ? `/services/${id}` : '/')}>取消</Button>
            </FieldGroup>
          </TitledCard>
          <Card>
            <CardContent className="py-4 text-xs leading-6 text-muted-foreground">
              <strong className="text-foreground">保存后，随时继续完善。</strong>
              <br />你可以编辑资料、添加附件，也可以通过收藏把常用服务放在最前面。
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  )
}
