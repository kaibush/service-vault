import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTheme } from '@/context/theme-provider'
import { useIsMobile } from '@/hooks/use-mobile'

export function Toaster({ ...props }: ToasterProps) {
  const { resolved } = useTheme()
  const mobile = useIsMobile()
  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      position={mobile ? 'bottom-center' : 'top-right'}
      richColors
      style={{
        '--normal-bg': 'var(--popover)',
        '--normal-text': 'var(--popover-foreground)',
        '--normal-border': 'var(--border)',
      } as CSSProperties}
      {...props}
    />
  )
}
