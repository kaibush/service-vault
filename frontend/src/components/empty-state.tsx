import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Card, CardContent } from '@/components/ui/card'

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  description: string
  action?: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('rounded-xl border-dashed bg-card shadow-none', className)}>
      <CardContent className="flex min-h-64 flex-col items-center justify-center py-12 text-center">
        <div className="mb-3 grid size-12 place-items-center rounded-xl border bg-muted/70 text-muted-foreground">{icon}</div>
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>
        {action ? <div className="mt-4">{action}</div> : null}
      </CardContent>
    </Card>
  )
}
