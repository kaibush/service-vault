import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  Check,
  CheckCircle2,
  Cloud,
  ExternalLink,
  HardDrive,
  Info,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  Paperclip,
  Save,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { toast } from 'sonner'
import { useCurrentUser } from '@/context/current-user'
import { api } from '@/lib/api'
import type { StorageSettings } from '@/types'
import { cn } from '@/lib/utils'
import { readPreference, writePreference } from '@/lib/preferences'
import { useTheme, type Theme } from '@/context/theme-provider'
import { SecurityPage } from '@/pages/security-page'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { PasswordInput } from '@/components/password-input'

const defaults: StorageSettings = {
  enabled: false,
  accountId: '',
  endpoint: '',
  bucket: '',
  accessKeyId: '',
  secretAccessKey: '',
  publicUrl: '',
  prefix: 'service-vault',
  configured: false,
  accessKeyConfigured: false,
  secretConfigured: false,
  maxUploadBytes: 0,
}

export function SettingsPage() {
  const user = useCurrentUser()
  const isAdmin = user.role === 'admin'
  const [params, setParams] = useSearchParams()
  const tab = (isAdmin
    ? ['storage', 'security', 'appearance']
    : ['security', 'appearance']
  ).includes(params.get('tab') || '')
    ? params.get('tab')!
    : 'appearance'
  return (
    <div className="page-shell flex max-w-6xl flex-col gap-6">
      <div>
        <p className="page-kicker">WORKSPACE SETTINGS</p>
        <h1 className="page-title">让工作空间更适合你</h1>
        <p className="page-description">
          管理外观、图片与附件存储，以及账户安全。
        </p>
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => setParams({ tab: v })}
        className="gap-6"
      >
        <TabsList variant="line" className="gap-4 border-b pb-2">
          <TabsTrigger value="appearance">
            <Palette />
            外观与偏好
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger value="storage">
              <Cloud />
              图片与附件
            </TabsTrigger>
          )}
          <TabsTrigger value="security">
            <ShieldCheck />
            账户安全
          </TabsTrigger>
        </TabsList>
        <TabsContent value="appearance">
          <AppearanceSettings />
        </TabsContent>
        {isAdmin && (
          <TabsContent value="storage">
            <StorageForm />
          </TabsContent>
        )}
        <TabsContent value="security">
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <SecurityPage embedded />
            <Card>
              <CardHeader>
                <span className="metric-icon tone-green">
                  <ShieldCheck className="size-4" />
                </span>
                <CardTitle>保护你的资料库</CardTitle>
                <CardDescription>
                  当前账号：{user.username}（
                  {user.role === 'admin' ? '管理员' : '成员'}）。
                </CardDescription>
              </CardHeader>
              <CardContent className="text-sm leading-7 text-muted-foreground">
                密码建议至少 12
                位。修改登录密码后，仅此账号在其他浏览器中的旧会话会退出，当前会话会继续保留。
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function AppearanceSettings() {
  const { theme, setTheme } = useTheme()
  const [autoSave, setAutoSave] = useState(() =>
    readPreference('sv-note-autosave', true),
  )
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle>界面主题</CardTitle>
          <CardDescription>
            选择熟悉的阅读环境，也可以跟随系统自动切换。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-3">
            {[
              { value: 'light', label: '浅色', icon: Sun },
              { value: 'dark', label: '深色', icon: Moon },
              { value: 'system', label: '跟随系统', icon: Monitor },
            ].map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                aria-pressed={theme === value}
                onClick={() => setTheme(value as Theme)}
                className={cn(
                  'flex flex-col items-center gap-3 rounded-xl border p-5 transition-colors',
                  theme === value
                    ? 'border-primary bg-primary/5'
                    : 'hover:border-primary/30',
                )}
              >
                <Icon className="size-6 text-muted-foreground" />
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {label}
                  {theme === value && (
                    <Check className="size-3.5 text-primary" />
                  )}
                </span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>编辑与保存</CardTitle>
          <CardDescription>偏好保存在当前浏览器中。</CardDescription>
        </CardHeader>
        <CardContent>
          <Field orientation="horizontal">
            <div className="flex-1">
              <FieldLabel htmlFor="settings-auto-save">笔记自动保存</FieldLabel>
              <FieldDescription>
                停止输入后自动保存已有笔记，新笔记手动创建。
              </FieldDescription>
            </div>
            <Switch
              id="settings-auto-save"
              checked={autoSave}
              onCheckedChange={(v) => {
                setAutoSave(v)
                writePreference('sv-note-autosave', v)
                toast.success('保存偏好已更新')
              }}
            />
          </Field>
        </CardContent>
      </Card>
      <Alert>
        <Info />
        <AlertTitle>随时回到你的工作节奏</AlertTitle>
        <AlertDescription>
          ⌘ / Ctrl K 搜索服务与笔记，⌘ / Ctrl S 保存笔记，按 ? 查看使用指南。
        </AlertDescription>
      </Alert>
    </div>
  )
}

function StorageForm() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['storage-settings'],
    queryFn: api.storageSettings,
  })
  const [cfg, setCfg] = useState<StorageSettings>(defaults)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState('')
  const [testResult, setTestResult] = useState('')
  useEffect(() => {
    if (query.data) setCfg(query.data)
  }, [query.data])
  function change(key: keyof StorageSettings, value: string | boolean) {
    setCfg((old) => ({ ...old, [key]: value }))
    setErrors((old) => ({ ...old, [key]: '' }))
    setServerError('')
    setTestResult('')
  }
  function validate() {
    const next: Record<string, string> = {}
    if (cfg.enabled) {
      if (!cfg.endpoint && !/^[a-fA-F0-9]{32}$/.test(cfg.accountId.trim()))
        next.accountId = '请输入 32 位 Cloudflare 账户 ID，或填写 S3 Endpoint'
      if (!cfg.bucket.trim()) next.bucket = '请输入存储桶名称'
      if (!cfg.accessKeyConfigured && !cfg.accessKeyId.trim())
        next.accessKeyId = '请输入 Access Key ID'
      if (!cfg.secretConfigured && !cfg.secretAccessKey.trim())
        next.secretAccessKey = '请输入 Secret Access Key'
      try {
        if (new URL(cfg.publicUrl).protocol !== 'https:')
          next.publicUrl = '公开地址请使用 HTTPS'
      } catch {
        next.publicUrl = '请输入完整的图床公开访问地址'
      }
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!validate()) return
    setSaving(true)
    setServerError('')
    try {
      const result = await api.saveStorageSettings(cfg)
      client.setQueryData(['storage-settings'], result)
      setCfg(result)
      toast.success('R2 存储设置已保存')
    } catch (error) {
      setServerError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }
  async function test() {
    if (!validate()) return
    setTesting(true)
    setTestResult('')
    setServerError('')
    try {
      const result = await api.testStorage({ ...cfg, enabled: true })
      setTestResult(result.message)
      toast.success('R2 连接成功')
    } catch (error) {
      setServerError(error instanceof Error ? error.message : '连接失败')
    } finally {
      setTesting(false)
    }
  }
  const input = (
    key:
      | 'accountId'
      | 'endpoint'
      | 'bucket'
      | 'accessKeyId'
      | 'secretAccessKey'
      | 'publicUrl'
      | 'prefix',
    label: string,
    placeholder: string,
    description?: string,
    secret = false,
  ) => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`r2-${key}`}>{label}</FieldLabel>
      {secret ? (
        <PasswordInput
          id={`r2-${key}`}
          value={cfg[key]}
          onChange={(e) => change(key, e.target.value)}
          placeholder={placeholder}
          aria-invalid={!!errors[key]}
          autoComplete="new-password"
        />
      ) : (
        <Input
          id={`r2-${key}`}
          value={cfg[key]}
          onChange={(e) => change(key, e.target.value)}
          placeholder={placeholder}
          aria-invalid={!!errors[key]}
          autoComplete="off"
        />
      )}
      {description && <FieldDescription>{description}</FieldDescription>}
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  )
  if (query.isLoading) return <Skeleton className="h-96 rounded-xl" />
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>无法加载存储设置</AlertTitle>
        <AlertDescription>
          {query.error.message}
          <Button variant="outline" onClick={() => query.refetch()}>
            重新加载
          </Button>
        </AlertDescription>
      </Alert>
    )
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <form noValidate onSubmit={save}>
        <Card className="gap-0 py-0">
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b py-5">
            <div className="flex items-center gap-3">
              <span className="metric-icon tone-blue">
                <Cloud className="size-4" />
              </span>
              <div>
                <CardTitle>Cloudflare R2</CardTitle>
                <CardDescription className="mt-1">
                  图片与附件的统一存储空间
                </CardDescription>
              </div>
            </div>
            <Badge variant={query.data?.configured ? 'success' : 'secondary'}>
              {query.data?.configured ? '已配置' : '待配置'}
            </Badge>
          </CardHeader>
          <CardContent className="py-6">
            <FieldGroup>
              <Field orientation="horizontal">
                <div className="flex-1">
                  <FieldLabel htmlFor="r2-enabled">启用 R2 存储</FieldLabel>
                  <FieldDescription>
                    上传图片与任意格式附件，插入笔记即可访问。
                  </FieldDescription>
                </div>
                <Switch
                  id="r2-enabled"
                  checked={cfg.enabled}
                  onCheckedChange={(v) => change('enabled', v)}
                />
              </Field>
              <FieldGroup className="grid sm:grid-cols-2">
                {input(
                  'accountId',
                  'Cloudflare 账户 ID',
                  '32 位账户 ID',
                  '在 Cloudflare 控制台的 R2 页面中查看。',
                )}
                {input('bucket', '存储桶名称', '例如 service-vault')}
                {input(
                  'accessKeyId',
                  'Access Key ID',
                  cfg.accessKeyConfigured
                    ? '已配置 · 留空保留原密钥'
                    : 'R2 API 访问密钥',
                  '密钥只用于服务端上传。',
                  true,
                )}
                {input(
                  'secretAccessKey',
                  'Secret Access Key',
                  cfg.secretConfigured
                    ? '已配置 · 留空保留原密钥'
                    : 'R2 API 私密密钥',
                  '加密保存，保存后不回传明文。',
                  true,
                )}
              </FieldGroup>
              {input(
                'publicUrl',
                '公开访问地址',
                'https://assets.example.com',
                '填写 R2 自定义域名或已启用的 r2.dev 地址，不包含存储桶名称。',
              )}
              {input(
                'endpoint',
                'S3 Endpoint（可选）',
                'https://<account-id>.r2.cloudflarestorage.com',
                '留空时由账户 ID 自动生成。EU 等区域可填写对应 Endpoint。',
              )}
              {input(
                'prefix',
                '文件路径前缀',
                'service-vault',
                '附件按年月自动归档，例如 service-vault/attachments/2026/11/。',
              )}
              {serverError && (
                <Alert variant="destructive">
                  <AlertTitle>操作未完成</AlertTitle>
                  <AlertDescription>{serverError}</AlertDescription>
                </Alert>
              )}
              {testResult && (
                <Alert>
                  <CheckCircle2 />
                  <AlertTitle>连接验证通过</AlertTitle>
                  <AlertDescription>{testResult}</AlertDescription>
                </Alert>
              )}
            </FieldGroup>
          </CardContent>
          <CardFooter className="justify-between gap-3 border-t py-4">
            <Button
              type="button"
              variant="outline"
              disabled={saving || testing}
              onClick={() => void test()}
            >
              {testing ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <HardDrive />
              )}
              测试连接
            </Button>
            <Button type="submit" disabled={saving || testing}>
              {saving ? <LoaderCircle className="animate-spin" /> : <Save />}
              保存配置
            </Button>
          </CardFooter>
        </Card>
      </form>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>三步完成连接</CardTitle>
            <CardDescription>
              连接存储桶，让图片与文件随笔记保存。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {[
              {
                title: '创建存储桶',
                text: '在 Cloudflare R2 创建一个存储桶，记下账户 ID 和桶名称。',
              },
              {
                title: '生成 API 密钥',
                text: '创建具有该存储桶对象读写权限的 R2 API 令牌，复制两项密钥。',
              },
              {
                title: '配置公开域名',
                text: '绑定自定义域名或启用 r2.dev，填入公开访问地址并保存。',
              },
            ].map((step, i) => (
              <div className="flex gap-3" key={i}>
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {i + 1}
                </span>
                <div>
                  <p className="text-sm font-medium">{step.title}</p>
                  <p className="mt-1 text-xs leading-6 text-muted-foreground">
                    {step.text}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
          <CardFooter>
            <Button asChild variant="outline" className="w-full">
              <a
                href="https://dash.cloudflare.com/?to=/:account/r2/overview"
                target="_blank"
                rel="noreferrer"
              >
                打开 Cloudflare
                <ExternalLink />
              </a>
            </Button>
          </CardFooter>
        </Card>
        <Alert>
          <PaperclipIcon />
          <AlertTitle>支持所有附件</AlertTitle>
          <AlertDescription>
            应用层不限制大小和格式。图片自动嵌入正文，文档、压缩包等附件插入为下载链接。上传完成后可导出
            Markdown 保留链接。
          </AlertDescription>
        </Alert>
      </div>
    </div>
  )
}

function PaperclipIcon() {
  return <Paperclip />
}
