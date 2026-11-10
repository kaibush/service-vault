import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { api, setCSRF } from '@/lib/api'
import { useCurrentUser } from '@/context/current-user'
import { formatDate } from '@/lib/utils'
import type { AuthStatus, User } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
} from '@/components/ui/field'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { PasswordInput } from '@/components/password-input'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EmptyState } from '@/components/empty-state'

export function UsersPage() {
  const current = useCurrentUser()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['users'], queryFn: api.users })
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<User | null | undefined>()
  const [deleting, setDeleting] = useState<User>()
  const [pendingDelete, setPendingDelete] = useState(false)
  const users = useMemo(
    () =>
      (query.data?.users || []).filter((u) =>
        `${u.username} ${u.displayName}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    [query.data, search],
  )
  async function remove() {
    if (!deleting) return
    setPendingDelete(true)
    try {
      await api.deleteUser(deleting.id)
      await client.invalidateQueries({ queryKey: ['users'] })
      setDeleting(undefined)
      toast.success('用户已删除，其登录会话已失效')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPendingDelete(false)
    }
  }
  return (
    <div className="page-shell flex flex-col gap-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">用户管理</h1>
          <p className="page-description">
            为每位用户设置独立的登录账号。用户共享工作空间中的服务、笔记和项目资料。
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus data-icon="inline-start" />
          添加用户
        </Button>
      </div>
      <div className="flex max-w-sm items-center gap-2">
        <Search className="size-4 text-muted-foreground" />
        <Input
          aria-label="搜索用户"
          placeholder="搜索用户名或显示名称"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {query.isLoading ? (
        <Skeleton className="h-64" />
      ) : query.isError ? (
        <EmptyState
          title="无法读取用户"
          description={query.error.message}
          action={<Button onClick={() => query.refetch()}>重试</Button>}
        />
      ) : !users.length ? (
        <EmptyState
          icon={<Users />}
          title="没有匹配的用户"
          description="调整搜索内容，或添加一个用户。"
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>用户</TableHead>
                <TableHead>角色</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead>最近登录</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{u.displayName}</span>
                      {u.id === current.id && (
                        <Badge variant="outline">当前用户</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {u.username}
                    </p>
                  </TableCell>
                  <TableCell>
                    {u.role === 'admin' ? '管理员' : '成员'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.disabled ? 'secondary' : 'success'}>
                      {u.disabled ? '已停用' : '已启用'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDate(u.createdAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {u.lastLoginAt ? formatDate(u.lastLoginAt) : '尚未登录'}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`编辑用户 ${u.username}`}
                        onClick={() => setEditing(u)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`删除用户 ${u.username}`}
                        disabled={u.id === current.id}
                        onClick={() => setDeleting(u)}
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
      <p className="text-sm text-muted-foreground">
        管理员可管理用户、模型供应商、存储设置和 Codex
        任务。成员可管理共享资料及自己的登录密码。
      </p>
      {editing !== undefined && (
        <UserEditor
          user={editing || undefined}
          onClose={() => setEditing(undefined)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => !v && !pendingDelete && setDeleting(undefined)}
        title={`删除用户「${deleting?.username || ''}」？`}
        description="该用户将无法登录，现有会话会失效。共享工作空间的资料将保留。"
        confirmText="删除用户"
        destructive
        loading={pendingDelete}
        onConfirm={remove}
      />
    </div>
  )
}

function UserEditor({ user, onClose }: { user?: User; onClose: () => void }) {
  const current = useCurrentUser()
  const client = useQueryClient()
  const [value, setValue] = useState({
    username: user?.username || '',
    displayName: user?.displayName || '',
    role: user?.role || ('member' as User['role']),
    disabled: user?.disabled || false,
    password: '',
  })
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const update = (next: Partial<typeof value>) => {
    setValue((v) => ({ ...v, ...next }))
    setError('')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    if (value.password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await api.saveUser(user?.id, value)
      if (result.csrfToken) setCSRF(result.csrfToken)
      if (result.user.id === current.id)
        client.setQueryData<AuthStatus>(['auth-status'], (previous) =>
          previous
            ? {
                ...previous,
                user: result.user,
                csrfToken: result.csrfToken || previous.csrfToken,
              }
            : previous,
        )
      await client.invalidateQueries({ queryKey: ['users'] })
      toast.success(user ? '用户已更新' : '用户已创建')
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user ? '编辑用户' : '添加用户'}</DialogTitle>
          <DialogDescription>
            {user
              ? '可修改账号资料、重置密码或停用账号。保存后，此用户的其他登录会话会退出。'
              : '创建后即可使用用户名和密码登录，无需公开注册。'}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-5" onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="user-username">用户名</FieldLabel>
              <Input
                id="user-username"
                required
                minLength={3}
                maxLength={64}
                pattern="[a-zA-Z0-9][a-zA-Z0-9._@\-]{2,63}"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={value.username}
                onChange={(e) => update({ username: e.target.value })}
              />
              <FieldDescription>
                3–64 位，支持字母、数字、点、下划线、@
                和短横线；登录时不区分大小写。
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="user-display-name">显示名称</FieldLabel>
              <Input
                id="user-display-name"
                maxLength={80}
                value={value.displayName}
                onChange={(e) => update({ displayName: e.target.value })}
                placeholder="留空使用用户名"
              />
            </Field>
            <Field>
              <FieldLabel id="user-role-label">角色</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                value={value.role}
                onValueChange={(role) =>
                  role && update({ role: role as User['role'] })
                }
                aria-labelledby="user-role-label"
              >
                <ToggleGroupItem value="member">成员</ToggleGroupItem>
                <ToggleGroupItem value="admin">管理员</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <Field orientation="horizontal">
              <div className="flex-1">
                <FieldLabel htmlFor="user-enabled">允许登录</FieldLabel>
                <FieldDescription>
                  停用后立即使此用户的登录会话失效。
                </FieldDescription>
              </div>
              <Switch
                id="user-enabled"
                checked={!value.disabled}
                disabled={user?.id === current.id}
                onCheckedChange={(enabled) => update({ disabled: !enabled })}
              />
            </Field>
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="user-password">
                {user ? '重置登录密码（选填）' : '登录密码'}
              </FieldLabel>
              <PasswordInput
                id="user-password"
                required={!user}
                minLength={12}
                maxLength={72}
                autoComplete="new-password"
                value={value.password}
                onChange={(e) => update({ password: e.target.value })}
                placeholder={user ? '留空保留原密码' : '至少 12 位'}
                aria-invalid={!!error}
              />
            </Field>
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="user-password-confirm">确认密码</FieldLabel>
              <PasswordInput
                id="user-password-confirm"
                required={!user || !!value.password}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  setError('')
                }}
                aria-invalid={!!error}
              />
            </Field>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
          <Button type="submit" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" />}保存用户
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
