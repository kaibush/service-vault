import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams, Link } from 'react-router-dom'
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  workspaceApi,
  type Account,
  type Project,
  type ImportInput,
  type ImportResult,
} from '@/lib/workspace-api'
import { formatDate, copyText } from '@/lib/utils'
import { downloadFile } from '@/lib/preferences'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from '@/components/ui/field'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { PasswordInput } from '@/components/password-input'
import { EmptyState } from '@/components/empty-state'
import { ConfirmDialog } from '@/components/confirm-dialog'

function ProjectSelect({
  projects,
  value,
  onChange,
  all = false,
}: {
  projects: Project[]
  value: string
  onChange: (v: string) => void
  all?: boolean
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label="选择项目">
        <SelectValue placeholder="选择项目" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {all && <SelectItem value="all">全部项目</SelectItem>}
          {projects.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
export function AccountsPage() {
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const project = params.get('project') || 'all'
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Account | null | undefined>()
  const [importOpen, setImportOpen] = useState(false)
  const [remove, setRemove] = useState<Account>()
  const [deleting, setDeleting] = useState(false)
  const [visible, setVisible] = useState<Record<string, string>>({})
  const [revealing, setRevealing] = useState('')
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: workspaceApi.projects,
  })
  const list = useQuery({
    queryKey: ['accounts'],
    queryFn: workspaceApi.accounts,
  })
  const items = useMemo(
    () =>
      (list.data?.accounts ?? []).filter(
        (a) =>
          (project === 'all' || a.projectId === project) &&
          `${a.label} ${a.username} ${a.notes}`
            .toLowerCase()
            .includes(search.toLowerCase()),
      ),
    [list.data, project, search],
  )
  const count = Math.max(1, Math.ceil(items.length / 50))
  const current = Math.min(count, page)
  const names = new Map(projects.data?.projects.map((p) => [p.id, p.name]))
  const refresh = () => client.invalidateQueries({ queryKey: ['accounts'] })
  const reveal = async (a: Account) => {
    if (a.id in visible) {
      setVisible((v) => {
        const next = { ...v }
        delete next[a.id]
        return next
      })
      return
    }
    setRevealing(a.id)
    try {
      const r = await workspaceApi.revealAccount(a.id)
      setVisible((v) => ({ ...v, [a.id]: r.password }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRevealing('')
    }
  }
  return (
    <div className="page-shell flex flex-col gap-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">账号与密码</h1>
          <p className="page-description">
            按项目整理账号、独立密码、备注和创建时间。密码加密保存，按需查看。
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload />
            批量导入
          </Button>
          <Button
            disabled={!projects.data?.projects.length}
            onClick={() => setEditing(null)}
          >
            <Plus />
            新增账号
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-52">
          <ProjectSelect
            projects={projects.data?.projects ?? []}
            value={project}
            all
            onChange={(v) => {
              setParams(v === 'all' ? {} : { project: v })
              setPage(1)
              setVisible({})
            }}
          />
        </div>
        <div className="flex min-w-48 flex-1 items-center gap-2">
          <Search className="size-4 text-muted-foreground" />
          <Input
            aria-label="搜索账号"
            placeholder="搜索名称、用户名和备注"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <Button asChild variant="outline">
          <Link to="/projects">管理项目</Link>
        </Button>
      </div>
      {list.isLoading ? (
        <Skeleton className="h-72" />
      ) : list.isError ? (
        <EmptyState
          title="无法读取账号"
          description={list.error.message}
          action={<Button onClick={() => list.refetch()}>重试</Button>}
        />
      ) : !items.length ? (
        <EmptyState
          icon={<KeyRound />}
          title="还没有匹配的账号"
          description="先创建项目，再新增账号或导入 CSV / JSON。"
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>项目 / 名称</TableHead>
                <TableHead>账号</TableHead>
                <TableHead>密码</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.slice((current - 1) * 50, current * 50).map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <div className="font-medium">{a.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {names.get(a.projectId)}
                    </div>
                    {a.url && (
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary"
                      >
                        打开网址
                      </a>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <span className="max-w-52 truncate">
                        {a.username || '未填写'}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`复制账号 ${a.label}`}
                        onClick={() =>
                          copyText(a.username)
                            .then(() => toast.success('账号已复制'))
                            .catch(() => toast.error('复制失败'))
                        }
                      >
                        <Copy />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <code className="max-w-52 break-all">
                        {a.id in visible
                          ? visible[a.id] || '空密码'
                          : a.passwordConfigured
                            ? '••••••••'
                            : '未设置'}
                      </code>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`${a.id in visible ? '隐藏' : '查看'}密码 ${a.label}`}
                        disabled={revealing === a.id}
                        onClick={() => void reveal(a)}
                      >
                        {revealing === a.id ? (
                          <LoaderCircle className="animate-spin" />
                        ) : a.id in visible ? (
                          <EyeOff />
                        ) : (
                          <Eye />
                        )}
                      </Button>
                      {a.id in visible && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`复制密码 ${a.label}`}
                          onClick={() =>
                            copyText(visible[a.id])
                              .then(() => toast.success('密码已复制'))
                              .catch(() => toast.error('复制失败'))
                          }
                        >
                          <Copy />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <p className="max-w-64 whitespace-pre-wrap break-words text-sm">
                      {a.notes || '—'}
                    </p>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatDate(a.createdAt)}
                  </TableCell>
                  <TableCell>
                    <div className="flex">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`编辑账号 ${a.label}`}
                        onClick={() => setEditing(a)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`删除账号 ${a.label}`}
                        onClick={() => setRemove(a)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>共 {items.length} 个账号</span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={current <= 1}
            onClick={() => setPage(current - 1)}
          >
            上一页
          </Button>
          {current} / {count}
          <Button
            variant="outline"
            size="sm"
            disabled={current >= count}
            onClick={() => setPage(current + 1)}
          >
            下一页
          </Button>
        </div>
      </div>
      {editing !== undefined && (
        <AccountEditor
          account={editing ?? undefined}
          projects={projects.data?.projects ?? []}
          projectId={project === 'all' ? '' : project}
          onClose={() => {
            setEditing(undefined)
            setVisible({})
          }}
        />
      )}
      {importOpen && (
        <AccountImport
          projects={projects.data?.projects ?? []}
          onClose={() => setImportOpen(false)}
        />
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(v) => !v && setRemove(undefined)}
        title="删除账号？"
        description={`将永久删除「${remove?.label ?? ''}」的账号、密码与备注。`}
        confirmText="删除账号"
        destructive
        loading={deleting}
        onConfirm={() => {
          if (!remove) return
          setDeleting(true)
          workspaceApi
            .deleteAccount(remove.id)
            .then(() => {
              refresh()
              setRemove(undefined)
              setVisible({})
            })
            .catch((e) => toast.error(e.message))
            .finally(() => setDeleting(false))
        }}
      />
    </div>
  )
}
function AccountEditor({
  account,
  projects,
  projectId,
  onClose,
}: {
  account?: Account
  projects: Project[]
  projectId: string
  onClose: () => void
}) {
  const client = useQueryClient()
  const [value, setValue] = useState({
    projectId: account?.projectId || projectId || projects[0]?.id || '',
    label: account?.label || '',
    username: account?.username || '',
    password: '',
    notes: account?.notes || '',
    url: account?.url || '',
    createdAt: new Date((account?.createdAt ?? Date.now() / 1000) * 1000)
      .toISOString()
      .slice(0, 16),
  })
  const [clear, setClear] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const change = (key: keyof typeof value, v: string) =>
    setValue((old) => ({ ...old, [key]: v }))
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await workspaceApi.saveAccount(account?.id, {
        ...value,
        password: clear ? '' : value.password || undefined,
        createdAt: Math.floor(Date.parse(value.createdAt + 'Z') / 1000),
      })
      await client.invalidateQueries({ queryKey: ['accounts'] })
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
          <DialogTitle>{account ? '编辑账号' : '新增账号'}</DialogTitle>
          <DialogDescription>
            每条账号可有独立密码、备注和创建时间。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel>所属项目</FieldLabel>
              <ProjectSelect
                projects={projects}
                value={value.projectId}
                onChange={(v) => change('projectId', v)}
              />
            </Field>
            {(
              [
                { key: 'label', label: '账号名称' },
                { key: 'username', label: '用户名 / 账号' },
                { key: 'url', label: '登录网址' },
              ] as const
            ).map((f) => (
              <Field key={f.key}>
                <FieldLabel htmlFor={`account-${f.key}`}>{f.label}</FieldLabel>
                <Input
                  id={`account-${f.key}`}
                  required={f.key === 'label'}
                  value={value[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                />
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor="account-password">密码</FieldLabel>
              <PasswordInput
                id="account-password"
                autoComplete="new-password"
                value={value.password}
                disabled={clear}
                onChange={(e) => change('password', e.target.value)}
              />
              <FieldDescription>
                {account ? '留空保留原密码。' : '密码会加密写入资料库。'}
              </FieldDescription>
              {account && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={clear}
                    onCheckedChange={(v) => setClear(v === true)}
                  />
                  清空已保存密码
                </label>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="account-notes">备注</FieldLabel>
              <Textarea
                id="account-notes"
                value={value.notes}
                onChange={(e) => change('notes', e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="account-created">创建时间（UTC）</FieldLabel>
              <Input
                id="account-created"
                type="datetime-local"
                required
                value={value.createdAt}
                onChange={(e) => change('createdAt', e.target.value)}
              />
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button disabled={pending} type="submit">
            {pending && <LoaderCircle className="animate-spin" />}保存账号
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
function AccountImport({
  projects,
  onClose,
}: {
  projects: Project[]
  onClose: () => void
}) {
  const client = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState<ImportInput>({
    format: 'csv',
    content: '',
    commit: false,
    projectId: '',
    skipDuplicates: true,
  })
  const [preview, setPreview] = useState<ImportResult>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const update = (v: Partial<ImportInput>) => {
    setInput((old) => ({ ...old, ...v }))
    setPreview(undefined)
    setError('')
  }
  async function run(commit: boolean) {
    setPending(true)
    setError('')
    try {
      const result = await workspaceApi.importAccounts({ ...input, commit })
      if (commit) {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['accounts'] }),
          client.invalidateQueries({ queryKey: ['projects'] }),
        ])
        toast.success(
          `已导入 ${result.imported} 条，跳过 ${result.skipped} 条重复账号`,
        )
        onClose()
      } else setPreview(result)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>批量导入账号</DialogTitle>
          <DialogDescription>
            支持 CSV 和 JSON 数组。CSV 可带表头，也可直接粘贴账号数据行。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() =>
              downloadFile(
                '账号导入模板.csv',
                '\uFEFF项目,名称,账号,密码,备注,网址,创建时间\n示例项目,管理后台,admin,请替换密码,示例备注,https://example.com,2026-01-01\n',
                'text/csv;charset=utf-8',
              )
            }
          >
            <Download />
            CSV 模板
          </Button>
          <Button variant="outline" onClick={() => file.current?.click()}>
            <Upload />
            选择 CSV / JSON
          </Button>
          <input
            ref={file}
            type="file"
            accept=".csv,.json"
            className="hidden"
            aria-label="选择账号导入文件"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              if (f.size > 1800000) {
                setError('文件过大，请分成小于 1.8 MiB 的文件')
                return
              }
              update({
                content: await f.text(),
                format: f.name.endsWith('.json') ? 'json' : 'csv',
              })
              e.target.value = ''
            }}
          />
        </div>
        <FieldGroup>
          <Field>
            <FieldLabel>导入项目</FieldLabel>
            <Select
              value={input.projectId || 'file'}
              onValueChange={(v) =>
                update({ projectId: v === 'file' ? '' : v })
              }
            >
              <SelectTrigger aria-label="导入目标项目">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="file">
                    使用文件中的项目名称（自动创建）
                  </SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="account-import-content">文件内容</FieldLabel>
            <Textarea
              id="account-import-content"
              className="min-h-36 font-mono"
              aria-describedby="account-import-help"
              value={input.content}
              onChange={(e) => update({ content: e.target.value })}
              placeholder="项目,名称,账号,密码,备注,网址,创建时间"
            />
            <FieldDescription id="account-import-help">
              无表头时须按项目、名称、账号、密码、备注、网址、创建时间排列，共 7 列。
              日期支持 2026-11-03 或 2026/11/03 11:13，未指定时区按 UTC。
            </FieldDescription>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={input.skipDuplicates}
              onCheckedChange={(v) => update({ skipDuplicates: v === true })}
            />
            跳过相同项目、名称和用户名的重复账号
          </label>
        </FieldGroup>
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="whitespace-pre-wrap">
              {error}
            </AlertDescription>
          </Alert>
        )}
        {preview && (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              可导入 {preview.imported} 条，跳过 {preview.skipped} 条，新建{' '}
              {preview.newProjects} 个项目。
            </p>
            <div className="max-h-40 overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>名称</TableHead>
                    <TableHead>账号</TableHead>
                    <TableHead>密码</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.accounts.slice(0, 50).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.label}</TableCell>
                      <TableCell>{a.username}</TableCell>
                      <TableCell>
                        {a.passwordConfigured ? '••••••••' : '未设置'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={pending || !input.content}
            onClick={() => void run(false)}
          >
            校验并预览
          </Button>
          <Button disabled={pending || !preview} onClick={() => void run(true)}>
            {pending && <LoaderCircle className="animate-spin" />}确认导入
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
