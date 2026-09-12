import { FormEvent, useState } from 'react'
import { LoaderCircle, LockKeyhole } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { AuthStatus } from '@/types'
import { Logo } from '@/components/logo'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function AuthPage({ status, onAuthenticated }: { status: AuthStatus; onAuthenticated: (csrfToken: string) => void }) {
  const setup = status.setupRequired
  const [setupToken, setSetupToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setLoading(true)
    try {
      const result = setup
        ? await api.setup({ setupToken, password, confirmPassword })
        : await api.login(password)
      onAuthenticated(result.csrfToken)
      toast.success(setup ? '初始化完成' : '登录成功')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="grid min-h-svh place-items-center bg-background p-4">
      <div className="w-full max-w-sm">
        <div className="mb-5 flex items-center gap-2.5">
          <Logo className="size-8" />
          <div>
            <div className="text-sm font-semibold tracking-tight">Service Vault</div>
            <div className="text-xs text-muted-foreground">私人服务资料库</div>
          </div>
        </div>
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-4">
            <CardTitle className="text-base">{setup ? '首次初始化' : '登录'}</CardTitle>
            <CardDescription className="mt-1">
              {setup ? '使用部署时生成的初始化令牌设置管理密码。' : '输入管理密码进入工作台。'}
            </CardDescription>
          </CardHeader>
          <CardContent className="py-4">
            <form className="space-y-3.5" onSubmit={submit} noValidate>
              {setup && (
                <div className="form-field">
                  <Label htmlFor="setup-token">初始化令牌</Label>
                  <Input id="setup-token" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} autoComplete="off" required />
                </div>
              )}
              <div className="form-field">
                <Label htmlFor="admin-password">{setup ? '管理密码' : '密码'}</Label>
                <PasswordInput id="admin-password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} minLength={12} maxLength={72} required />
              </div>
              {setup && (
                <div className="form-field">
                  <Label htmlFor="confirm-password">确认密码</Label>
                  <PasswordInput id="confirm-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={72} required />
                </div>
              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <LoaderCircle className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
                {setup ? '完成初始化' : '进入工作台'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
