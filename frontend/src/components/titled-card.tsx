import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { IconBadge, type IconBadgeTone } from '@/components/ui/icon-badge'

export function TitledCard({
  title,
  description,
  icon,
  iconTone = 'muted',
  action,
  children,
  className,
  contentClassName,
}: {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  iconTone?: IconBadgeTone
  action?: ReactNode
  children?: ReactNode
  className?: string
  contentClassName?: string
}) {
  return (
    <Card className={cn('gap-0 overflow-hidden py-0', className)}>
      <CardHeader className="border-b py-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon != null ? <IconBadge tone={iconTone} size="sm">{icon}</IconBadge> : null}
            <div className="min-w-0">
              <CardTitle className="text-sm tracking-tight">{title}</CardTitle>
              {description != null ? <CardDescription className="mt-0.5 text-xs leading-5">{description}</CardDescription> : null}
            </div>
          </div>
          {action != null ? <div className="shrink-0">{action}</div> : null}
        </div>
      </CardHeader>
      {children != null ? <CardContent className={cn('py-4', contentClassName)}>{children}</CardContent> : null}
    </Card>
  )
}
