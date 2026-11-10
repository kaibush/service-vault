import { FormEvent, useState } from 'react'
import {
  ArrowRight,
  Boxes,
  Cloud,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  NotebookPen,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { AuthStatus, User } from '@/types'
import { Logo } from '@/components/logo'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { ThemeSwitch } from '@/components/theme-switch'

export function AuthPage({
  status,
  onAuthenticated,
}: {
  status: AuthStatus
  onAuthenticated: (csrfToken: string, user: User) => void
}) {
  const setup = status.setupRequired
  const [setupToken, setSetupToken] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!username.trim()) {
      setError('请输入用户名')
      return
    }
    if (!password) {
      setError('请输入密码')
      return
    }
    if (setup && password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }
    setLoading(true)
    try {
      const result = setup
        ? await api.setup({
            setupToken,
            username,
            displayName,
            password,
            confirmPassword,
          })
        : await api.login(username, password)
      onAuthenticated(result.csrfToken, result.user)
      toast.success(setup ? '初始化完成' : '登录成功')
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative min-h-dvh bg-card">
      <header className="absolute inset-x-0 top-0 flex items-center justify-between px-6 py-5 lg:px-10">
        <div className="flex items-center gap-2.5">
          <Logo className="size-9" />
          <span className="text-base font-bold tracking-tight">
            Service Vault
          </span>
        </div>
        <ThemeSwitch />
      </header>
      <div className="grid min-h-dvh lg:grid-cols-2">
        <section className="auth-grid hidden flex-col justify-center border-r bg-background px-12 py-28 lg:flex xl:px-20">
          <div className="mx-auto w-full max-w-lg">
            <span className="mb-6 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-medium text-primary">
              <ShieldCheck className="size-3.5" />
              只属于你的私人工作空间
            </span>
            <h1 className="text-4xl font-bold leading-[1.35] tracking-tight xl:text-5xl">
              把服务与知识，
              <br />
              <span className="text-primary">收进你的私人空间。</span>
            </h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-muted-foreground">
              服务入口、登录凭据、知识笔记与附件，在一处整理。让日常访问更轻松，让每一次记录都有价值。
            </p>
            <div className="mt-9 flex flex-col gap-4">
              {[
                {
                  icon: Boxes,
                  title: '服务，一目了然',
                  text: '分类、收藏与快速访问，找回清晰的工作节奏。',
                },
                {
                  icon: NotebookPen,
                  title: '知识，持续积累',
                  text: 'Markdown、代码、图表，把经验变成自己的知识库。',
                },
                {
                  icon: Cloud,
                  title: '资料，随手收纳',
                  text: '连接 R2 图床，图片与任意附件直接插入笔记。',
                },
              ].map(({ icon: Icon, title, text }) => (
                <div className="flex items-center gap-3" key={title}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-card text-primary">
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-10 flex items-center gap-2 border-t pt-5 text-xs text-muted-foreground">
              <LockKeyhole className="size-3.5" />
              独立登录 · 凭据加密 · 共享工作空间
            </div>
          </div>
        </section>
        <section className="flex flex-col items-center justify-center px-6 py-28">
          <div className="w-full max-w-sm">
            <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
              <KeyRound className="size-6" />
            </span>
            <h2 className="text-2xl font-bold tracking-tight">
              {setup ? '建立你的私人空间' : '欢迎回来'}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {setup
                ? '完成初始化，开始整理你的服务与知识。'
                : '使用用户名和密码登录工作空间。'}
            </p>
            <form className="mt-8" onSubmit={submit} noValidate>
              <FieldGroup>
                {setup && (
                  <Field>
                    <FieldLabel htmlFor="setup-token">初始化令牌</FieldLabel>
                    <Input
                      id="setup-token"
                      value={setupToken}
                      onChange={(event) => setSetupToken(event.target.value)}
                      autoComplete="off"
                      placeholder="部署时生成的初始化令牌"
                      required
                    />
                  </Field>
                )}
                <Field data-invalid={!!error}>
                  <FieldLabel htmlFor="login-username">用户名</FieldLabel>
                  <Input
                    id="login-username"
                    value={username}
                    onChange={(event) => {
                      setUsername(event.target.value)
                      setError('')
                    }}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={64}
                    placeholder={setup ? '设置管理员用户名' : '输入你的用户名'}
                    required
                    aria-invalid={!!error}
                  />
                </Field>
                {setup && (
                  <Field>
                    <FieldLabel htmlFor="display-name">
                      显示名称（选填）
                    </FieldLabel>
                    <Input
                      id="display-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={80}
                      placeholder="你希望显示的名字"
                      autoComplete="nickname"
                    />
                  </Field>
                )}
                <Field data-invalid={!!error}>
                  <FieldLabel htmlFor="admin-password">密码</FieldLabel>
                  <PasswordInput
                    id="admin-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setError('')
                    }}
                    autoComplete={setup ? 'new-password' : 'current-password'}
                    placeholder={
                      setup ? '至少 12 位，建议使用独立密码' : '输入你的密码'
                    }
                    minLength={12}
                    maxLength={72}
                    required
                  />
                </Field>
                {setup && (
                  <Field>
                    <FieldLabel htmlFor="confirm-password">确认密码</FieldLabel>
                    <PasswordInput
                      id="confirm-password"
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(event.target.value)
                      }
                      autoComplete="new-password"
                      placeholder="再次输入密码"
                      minLength={12}
                      maxLength={72}
                      required
                    />
                  </Field>
                )}
                {error && <FieldError>{error}</FieldError>}
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={loading}
                >
                  {loading ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <LockKeyhole className="size-4" />
                  )}
                  {setup ? '创建工作空间' : '进入工作空间'}
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </FieldGroup>
            </form>
            <p className="mt-5 text-xs leading-5 text-muted-foreground">
              {setup
                ? '首次创建的用户为管理员，可在登录后添加其他用户。'
                : '从旧版升级？使用 admin 和原管理密码登录。其他用户请联系管理员创建账号。'}
            </p>
            <p className="mt-7 text-center text-xs text-muted-foreground">
              Service Vault · 服务与知识，井然有序
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}
