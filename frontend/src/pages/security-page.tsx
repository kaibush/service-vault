import { useState } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api, setCSRF } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const schema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
  newPassword: z.string().min(12, '新密码至少 12 个字符').max(72, '新密码过长'),
  confirmPassword: z.string().min(1, '请再次输入新密码'),
}).refine((value) => value.newPassword === value.confirmPassword, { path: ['confirmPassword'], message: '两次输入的新密码不一致' })

type Values = z.infer<typeof schema>

export function SecurityPage() {
  const [saving, setSaving] = useState(false)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } })
  const submit = async (values: Values) => {
    setSaving(true)
    try {
      const result = await api.changePassword(values)
      setCSRF(result.csrfToken)
      form.reset()
      toast.success(result.message)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '修改失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="page-header"><div><h1 className="page-title">安全设置</h1><p className="page-description">管理唯一的管理员密码和登录会话。</p></div></div>
      <Card>
        <CardHeader><div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><LockKeyhole className="h-5 w-5" /></div><CardTitle>修改管理密码</CardTitle><CardDescription>修改后，除当前浏览器外的所有旧会话都会立即失效。</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(submit)} className="max-w-md space-y-5">
            <PasswordField id="current" label="当前密码" registration={form.register('currentPassword')} error={form.formState.errors.currentPassword?.message} autoComplete="current-password" />
            <PasswordField id="new" label="新密码" registration={form.register('newPassword')} error={form.formState.errors.newPassword?.message} autoComplete="new-password" />
            <PasswordField id="confirm" label="确认新密码" registration={form.register('confirmPassword')} error={form.formState.errors.confirmPassword?.message} autoComplete="new-password" />
            <Button type="submit" disabled={saving} className="gap-2">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}保存新密码</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

function PasswordField({ id, label, registration, error, autoComplete }: { id: string; label: string; registration: UseFormRegisterReturn; error?: string; autoComplete: string }) {
  return <div className="form-field"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={autoComplete} {...registration} />{error && <p className="field-error">{error}</p>}</div>
}
