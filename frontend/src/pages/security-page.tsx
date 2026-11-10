import { useState } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api, setCSRF } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/password-input'
import { TitledCard } from '@/components/titled-card'
import { PageHeader } from '@/components/page-header'
import { Field, FieldGroup, FieldLabel, FieldError } from '@/components/ui/field'

const textField = (empty: string, min = 1, max = 72, tooShort?: string, tooLong = '密码过长') =>
  z.preprocess(
    (value) => (value == null ? '' : String(value)),
    z.string().min(min, tooShort ?? empty).max(max, tooLong),
  )

const schema = z.object({
  currentPassword: textField('请输入当前密码'),
  newPassword: textField('请输入新密码', 12, 72, '新密码至少 12 个字符', '新密码过长'),
  confirmPassword: textField('请再次输入新密码'),
}).refine((value) => value.newPassword === value.confirmPassword, { path: ['confirmPassword'], message: '两次输入的新密码不一致' })

type Values = { currentPassword: string; newPassword: string; confirmPassword: string }

export function SecurityPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [saving, setSaving] = useState(false)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' }, shouldUnregister: false })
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
    <div className="page-shell max-w-3xl">
      {!embedded && <PageHeader
        title="安全设置"
        description="修改后，此账号在其他浏览器中的旧会话会立即失效。"
      />}
      <TitledCard title="修改登录密码" description="使用至少 12 位密码。当前会话会保留。" icon={<LockKeyhole />} iconTone="muted">
        <form noValidate onSubmit={form.handleSubmit(submit)} className="max-w-md"><FieldGroup>
          <PasswordField id="current" label="当前密码" registration={form.register('currentPassword')} error={form.formState.errors.currentPassword?.message} autoComplete="current-password" />
          <PasswordField id="new" label="新密码" registration={form.register('newPassword')} error={form.formState.errors.newPassword?.message} autoComplete="new-password" />
          <PasswordField id="confirm" label="确认新密码" registration={form.register('confirmPassword')} error={form.formState.errors.confirmPassword?.message} autoComplete="new-password" />
          <Button type="submit" disabled={saving} className="gap-2">
            {saving ? <LoaderCircle className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
            保存新密码
          </Button>
        </FieldGroup></form>
      </TitledCard>
    </div>
  )
}

function PasswordField({ id, label, registration, error, autoComplete }: { id: string; label: string; registration: UseFormRegisterReturn; error?: string; autoComplete: string }) {
  return (
    <Field data-invalid={!!error}><FieldLabel htmlFor={id}>{label}</FieldLabel><PasswordInput id={id} autoComplete={autoComplete} aria-invalid={!!error} {...registration} />{error && <FieldError>{error}</FieldError>}</Field>
  )
}
