import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Pencil,
  Trash2,
  Plug,
  LoaderCircle,
  Terminal,
} from 'lucide-react'
import { toast } from 'sonner'
import { workspaceApi, type Provider } from '@/lib/workspace-api'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from '@/components/ui/field'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { PasswordInput } from '@/components/password-input'
import { ConfirmDialog } from '@/components/confirm-dialog'
export function ProvidersPage() {
  const client = useQueryClient()
  const list = useQuery({
    queryKey: ['providers'],
    queryFn: workspaceApi.providers,
  })
  const runner = useQuery({
    queryKey: ['runner'],
    queryFn: workspaceApi.runner,
    retry: false,
  })
  const [editing, setEditing] = useState<Provider | null | undefined>()
  const [remove, setRemove] = useState<Provider>()
  const [pending, setPending] = useState('')
  const [result, setResult] = useState('')
  return (
    <div className="page-shell flex flex-col gap-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">模型供应商</h1>
          <p className="page-description">
            本机 Codex 登录配置与自定义 Responses API
            供应商可分别用于不同项目会话。
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus />
          添加供应商
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal />
            本机 Codex
            <Badge variant={runner.data?.available ? 'success' : 'secondary'}>
              {runner.data?.available ? '执行器已连接' : '执行器未连接'}
            </Badge>
          </CardTitle>
          <CardDescription>
            使用执行器所在主机已有的 Codex
            登录和模型配置。供应商密钥只保存在服务器并加密写入资料库。
          </CardDescription>
        </CardHeader>
        <CardContent>
          {runner.isError && (
            <p className="text-sm text-destructive">{runner.error.message}</p>
          )}
          <Button
            variant="outline"
            disabled={runner.isFetching}
            onClick={() => runner.refetch()}
          >
            检查执行器连接
          </Button>
        </CardContent>
      </Card>
      {list.isError && (
        <Alert variant="destructive">
          <AlertDescription>{list.error.message}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {list.data?.providers.map((p) => (
          <Card key={p.id}>
            <CardHeader>
              <CardTitle>{p.name}</CardTitle>
              <CardDescription className="break-all">
                {p.baseUrl}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p className="text-sm">默认模型：{p.model}</p>
              <p className="text-sm text-muted-foreground">
                {p.keyConfigured ? 'API 密钥已加密保存' : '未设置 API 密钥'}
              </p>
            </CardContent>
            <CardFooter className="flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!!pending}
                onClick={() => {
                  setPending(p.id)
                  setResult('')
                  workspaceApi
                    .testProvider(p.id)
                    .then((r) => {
                      setResult(
                        `${p.name}：${r.message}\n${r.models.slice(0, 30).join('、')}`,
                      )
                    })
                    .catch((e) => toast.error(e.message))
                    .finally(() => setPending(''))
                }}
              >
                {pending === p.id ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Plug />
                )}
                测试连接
              </Button>
              <Button variant="ghost" onClick={() => setEditing(p)}>
                <Pencil />
                编辑
              </Button>
              <Button
                variant="ghost"
                aria-label={`删除供应商 ${p.name}`}
                onClick={() => setRemove(p)}
              >
                <Trash2 />
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
      {result && (
        <Alert>
          <AlertTitle>连接结果</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap break-all">
            {result}
          </AlertDescription>
        </Alert>
      )}
      {editing !== undefined && (
        <ProviderEditor
          provider={editing ?? undefined}
          onClose={() => setEditing(undefined)}
        />
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(v) => !v && setRemove(undefined)}
        title="删除供应商配置？"
        description="已保存的会话记录会保留，使用此供应商的会话将无法继续执行。"
        confirmText="删除配置"
        destructive
        loading={!!pending}
        onConfirm={() => {
          if (!remove) return
          setPending(remove.id)
          workspaceApi
            .deleteProvider(remove.id)
            .then(() => {
              client.invalidateQueries({ queryKey: ['providers'] })
              setRemove(undefined)
            })
            .catch((e) => toast.error(e.message))
            .finally(() => setPending(''))
        }}
      />
    </div>
  )
}
function ProviderEditor({
  provider,
  onClose,
}: {
  provider?: Provider
  onClose: () => void
}) {
  const client = useQueryClient()
  const [value, setValue] = useState({
    name: provider?.name || '',
    baseUrl: provider?.baseUrl || 'https://api.openai.com/v1',
    model: provider?.model || '',
    apiKey: '',
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const set = (key: keyof typeof value, v: string) =>
    setValue((old) => ({ ...old, [key]: v }))
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await workspaceApi.saveProvider(provider?.id, value)
      await client.invalidateQueries({ queryKey: ['providers'] })
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{provider ? '编辑供应商' : '添加供应商'}</DialogTitle>
          <DialogDescription>
            填写支持 OpenAI Responses API 的供应商。Codex
            会使用此配置实际执行任务。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <FieldGroup>
            {(
              [
                {
                  key: 'name',
                  label: '供应商名称',
                  placeholder: '例如：团队 API',
                },
                {
                  key: 'baseUrl',
                  label: 'API Base URL',
                  placeholder: 'https://api.example.com/v1',
                },
                {
                  key: 'model',
                  label: '默认模型',
                  placeholder: '填写供应商支持的模型 ID',
                },
              ] as const
            ).map((f) => (
              <Field key={f.key}>
                <FieldLabel htmlFor={`provider-${f.key}`}>{f.label}</FieldLabel>
                <Input
                  required
                  id={`provider-${f.key}`}
                  value={value[f.key]}
                  placeholder={f.placeholder}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor="provider-key">API Key</FieldLabel>
              <PasswordInput
                id="provider-key"
                autoComplete="new-password"
                value={value.apiKey}
                onChange={(e) => set('apiKey', e.target.value)}
              />
              <FieldDescription>
                {provider?.keyConfigured
                  ? '留空保留已保存密钥，保存后不会回显。'
                  : '只发送到当前服务器，加密保存。'}
              </FieldDescription>
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" />}保存供应商
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
