import type { ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const iconBadgeVariants = cva('flex shrink-0 items-center justify-center [&>svg]:shrink-0', {
  variants: {
    tone: {
      muted: 'bg-muted text-muted-foreground',
      primary: 'bg-primary/10 text-primary',
      success: 'bg-muted text-muted-foreground',
      warning: 'bg-muted text-muted-foreground',
      info: 'bg-primary/10 text-primary',
      destructive: 'bg-destructive/10 text-destructive',
    },
    size: {
      sm: 'size-7 rounded-full [&>svg]:size-3.5',
      md: 'size-8 rounded-full [&>svg]:size-4',
      lg: 'size-10 rounded-xl [&>svg]:size-5',
    },
  },
  defaultVariants: { tone: 'primary', size: 'md' },
})

export type IconBadgeTone = NonNullable<VariantProps<typeof iconBadgeVariants>['tone']>

export function IconBadge({
  children,
  tone,
  size,
  className,
}: {
  children?: ReactNode
  tone?: IconBadgeTone
  size?: VariantProps<typeof iconBadgeVariants>['size']
  className?: string
}) {
  return (
    <span className={cn(iconBadgeVariants({ tone, size }), className)} aria-hidden>
      {children}
    </span>
  )
}
