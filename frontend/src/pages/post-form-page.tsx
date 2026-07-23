import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, LoaderCircle, Save, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Markdown, MarkdownEditor } from '@/components/markdown'

const schema = z.object({
  title: z.string().trim().min(1, '请输入标题').max(200, '标题最多 200 个字符'),
  tags: z.string().trim().max(500, '标签内容过长'),
  content: z.string().max(1024 * 1024, '正文最多 1 MiB'),
})

type FormValues = z.infer<typeof schema>

const defaults: FormValues = { title: '', tags: '', content: '' }

export function PostFormPage() {
  const { id } = useParams()
  const editing = Boolean(id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const [preview, setPreview] = useState(false)
  const detail = useQuery({ queryKey: ['post', id], queryFn: () => api.post(id!), enabled: editing })
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults })

  useEffect(() => {
    if (detail.data) {
      form.reset({ title: detail.data.title, tags: detail.data.tags, content: detail.data.content })
    }
  }, [detail.data, form])

  const mutation = useMutation({
    mutationFn: (values: FormValues) => (editing ? api.updatePost(id!, values) : api.createPost(values)),
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ['posts'] })
      client.setQueryData(['post', String(result.id)], result)
      toast.success(editing ? '笔记已保存' : '笔记已发布')
      navigate(`/posts/${result.id}`)
    },
    onError: (error) => toast.error(error.message),
  })

  const remove = useMutation({
    mutationFn: () => api.deletePost(id!),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['posts'] })
      toast.success('笔记已删除')
      navigate('/posts')
    },
    onError: (error) => toast.error(error.message),
  })

  if (editing && detail.isLoading) return <div className="grid min-h-72 place-items-center"><LoaderCircle className="h-7 w-7 animate-spin text-primary" /></div>
  if (editing && detail.isError) return <Card><CardContent className="p-8 text-center"><p>无法读取笔记。</p><Button asChild variant="outline" className="mt-4"><Link to="/posts">返回列表</Link></Button></CardContent></Card>

  return (
    <>
      <div className="page-header">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2 gap-2"><Link to={editing ? `/posts/${id}` : '/posts'}><ArrowLeft className="h-4 w-4" />返回</Link></Button>
          <h1 className="page-title">{editing ? '编辑笔记' : '新建笔记'}</h1>
          <p className="page-description">标题、标签和正文都以明文保存在 SQLite。</p>
        </div>
        <Button type="button" variant="outline" className="gap-2" onClick={() => setPreview((value) => !value)}><Eye className="h-4 w-4" />{preview ? '返回编辑' : '预览'}</Button>
      </div>

      <form onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>基本信息</CardTitle><CardDescription>标题会显示在列表中,标签用中英文逗号分隔。</CardDescription></CardHeader>
            <CardContent className="grid gap-5">
              <Field label="标题" error={form.formState.errors.title?.message}><Input {...form.register('title')} placeholder="例如:今日部署记录" autoFocus /></Field>
              <Field label="标签" error={form.formState.errors.tags?.message}><Input {...form.register('tags')} placeholder="Docker, 部署, 笔记" /></Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>正文</CardTitle><CardDescription>支持 Markdown 表格、列表、代码块和链接;原始 HTML 不会执行。</CardDescription></CardHeader>
            <CardContent>
              <Controller control={form.control} name="content" render={({ field }) => preview ? <div className="min-h-64 rounded-lg border bg-muted/20 p-5"><Markdown value={field.value} /></div> : <MarkdownEditor {...field} />} />
              {form.formState.errors.content && <p className="field-error mt-2">{form.formState.errors.content.message}</p>}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card>
            <CardHeader><CardTitle className="text-base">保存</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Button type="submit" className="w-full gap-2" disabled={mutation.isPending}>{mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{editing ? '保存修改' : '发布笔记'}</Button>
              <Button type="button" variant="outline" className="w-full" onClick={() => navigate(editing ? `/posts/${id}` : '/posts')}>取消</Button>
            </CardContent>
          </Card>
          {editing && (
            <Card className="border-destructive/30">
              <CardHeader><CardTitle className="text-base text-destructive">危险操作</CardTitle><CardDescription>删除后无法恢复。</CardDescription></CardHeader>
              <CardContent>
                <Button type="button" variant="destructive" className="w-full gap-2" disabled={remove.isPending} onClick={() => { if (window.confirm('确定永久删除这条笔记吗?')) remove.mutate() }}>
                  {remove.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}删除笔记
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </form>
    </>
  )
}

function Field({ label, error, className = '', children }: { label: string; error?: string; className?: string; children: React.ReactNode }) {
  return <div className={`form-field ${className}`}><Label>{label}</Label>{children}{error && <p className="field-error">{error}</p>}</div>
}
