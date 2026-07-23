import { FormEvent, useState } from 'react'
import { KeyRound, LoaderCircle, LockKeyhole, ServerCog, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { AuthStatus } from '@/types'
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
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-muted/30 p-4">
      <div className="pointer-events-none absolute -left-24 top-0 h-96 w-96 rounded-full bg-primary/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-blue-400/10 blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary text-primary-foreground shadow-lg"><ServerCog className="h-6 w-6" /></div>
          <div><h1 className="text-xl font-bold">Service Vault</h1><p className="text-xs text-muted-foreground">Private service dashboard</p></div>
        </div>
        <Card className="shadow-soft">
          <CardHeader>
            <div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">{setup ? <ShieldCheck className="h-5 w-5" /> : <LockKeyhole className="h-5 w-5" />}</div>
            <CardTitle>{setup ? '首次初始化' : '管理员登录'}</CardTitle>
            <CardDescription>{setup ? '使用部署时生成的初始化令牌设置唯一的管理密码。' : '这是你的私人服务资料库，请输入管理密码。'}</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-5" onSubmit={submit}>
              {setup && (
                <div className="form-field">
                  <Label htmlFor="setup-token">初始化令牌</Label>
                  <div className="relative"><KeyRound className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="setup-token" className="pl-9 font-mono" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} autoComplete="off" required /></div>
                  <p className="text-xs text-muted-foreground">在服务器执行文档中的令牌查看命令获取，不会写入部署日志。</p>
                </div>
              )}
              <div className="form-field">
                <Label htmlFor="admin-password">管理密码</Label>
                <Input id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} minLength={12} maxLength={72} required />
                {setup && <p className="text-xs text-muted-foreground">至少 12 个字符，最多 72 个 UTF-8 字节。</p>}
              </div>
              {setup && (
                <div className="form-field">
                  <Label htmlFor="confirm-password">确认密码</Label>
                  <Input id="confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={72} required />
                </div>
              )}
              <Button className="w-full" type="submit" disabled={loading}>{loading && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}{setup ? '完成初始化' : '登录'}</Button>
            </form>
          </CardContent>
        </Card>
        <p className="mt-5 text-center text-xs text-muted-foreground">账号、密码、备注和截图均在服务器端加密保存</p>
      </div>
    </main>
  )
}
