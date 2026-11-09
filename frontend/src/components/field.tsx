import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Field as UIField, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'

export function Field({
  label,
  error,
  hint,
  className,
  children,
  htmlFor,
}: {
  label: string
  error?: string
  hint?: string
  className?: string
  children: ReactNode
  htmlFor?: string
}) {
  return (
    <UIField data-invalid={!!error} className={cn('form-field', className)}>
      <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
      {children}
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </UIField>
  )
}
