import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, LoaderCircle, Save, Star } from 'lucide-react'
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
  password: textField(16384, '密码内容过长'),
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
  const editing = Boolean(id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ['service', id], queryFn: () => api.service(id!), enabled: editing })
  const categories = useQuery({ queryKey: ['service-categories'], queryFn: () => api.services() })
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
    mutationFn: (values: FormValues) => {
      const payload = { ...values, password: values.password || undefined }
      return editing ? api.updateService(id!, payload) : api.createService(payload)
    },
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ['services'] })
      client.invalidateQueries({ queryKey: ['service-categories'] })
      client.setQueryData(['service', String(result.service.id)], result)
      toast.success(editing ? '服务已保存' : '服务已创建')
      navigate(`/services/${result.service.id}`)
    },
    onError: (error) => toast.error(error.message),
  })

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
          <p className="page-description">账号、密码和备注会先加密，再写入 SQLite。</p>
        </div>
      </div>

      <form noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-4">
          <TitledCard title="基本信息" description="名称和网址会显示在服务卡片上。">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="服务名称" error={form.formState.errors.title?.message} className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="title"
                  render={({ field, fieldState }) => (
                    <Input {...field} value={field.value ?? ''} placeholder="例如：Portainer" autoFocus aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
              <Field label="服务网址" error={form.formState.errors.url?.message} className="sm:col-span-2">
                <Controller
                  control={form.control}
                  name="url"
                  render={({ field, fieldState }) => (
                    <Input {...field} value={field.value ?? ''} type="text" inputMode="url" autoComplete="url" placeholder="https://portainer.example.com" aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
              <Field label="分类" error={form.formState.errors.category?.message}>
                <Controller
                  control={form.control}
                  name="category"
                  render={({ field, fieldState }) => (
                    <Input {...field} value={field.value ?? ''} list="category-list" placeholder="服务器管理" aria-invalid={fieldState.invalid} />
                  )}
                />
                <datalist id="category-list">{categories.data?.categories.map((item) => <option key={item} value={item} />)}</datalist>
              </Field>
              <Field label="标签" error={form.formState.errors.tags?.message} hint="使用中英文逗号分隔。">
                <Controller
                  control={form.control}
                  name="tags"
                  render={({ field, fieldState }) => (
                    <Input {...field} value={field.value ?? ''} placeholder="Docker, 管理, VPS" aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
            </div>
          </TitledCard>

          <TitledCard title="登录凭据" description="密码默认不会出现在详情接口中，必须单独点击查看。">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="账号" error={form.formState.errors.username?.message}>
                <Controller
                  control={form.control}
                  name="username"
                  render={({ field, fieldState }) => (
                    <Input {...field} value={field.value ?? ''} autoComplete="off" placeholder="admin@example.com" aria-invalid={fieldState.invalid} />
                  )}
                />
              </Field>
              <Field label={editing ? '新密码' : '密码'} error={form.formState.errors.password?.message}>
                <Controller
                  control={form.control}
                  name="password"
                  render={({ field, fieldState }) => (
                    <PasswordInput {...field} value={field.value ?? ''} autoComplete="new-password" placeholder={editing ? '留空则保持原密码' : '服务登录密码'} aria-invalid={fieldState.invalid} />
                  )}
                />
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
            </div>
          </TitledCard>

          <TitledCard title="详细备注" description="使用 Markdown 编写部署命令、续费信息和注意事项。">
            <Controller
              control={form.control}
              name="notes"
              render={({ field }) => (
                <MarkdownEditor value={field.value} onChange={field.onChange} height="420px" placeholder="记录部署命令、注意事项、续费信息等……" />
              )}
            />
            {form.formState.errors.notes && <p className="field-error mt-2">{form.formState.errors.notes.message}</p>}
          </TitledCard>
        </div>

        <div className="space-y-4 xl:sticky xl:top-3 xl:self-start">
          <TitledCard title="保存设置">
            <div className="space-y-5">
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
            </div>
          </TitledCard>
          <Card>
            <CardContent className="py-4 text-xs leading-6 text-muted-foreground">
              <strong className="text-foreground">截图在创建后上传。</strong>
              <br />先保存服务，再从详情页添加最多 10 张 PNG、JPEG、GIF 或 WebP 图片。
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  )
}
