import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { cn, copyText } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export function CopyButton({
  value,
  label = '已复制',
  className,
  disabled,
}: {
  value: string
  label?: string
  className?: string
  disabled?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!value || disabled) return
    try {
      await copyText(value)
      setCopied(true)
      toast.success(label)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      toast.error('复制失败，请手动选择')
    }
  }
  return (
    <Button type="button" variant="ghost" size="icon" className={cn('size-7 shrink-0', className)} title="复制" disabled={disabled || !value} onClick={copy}>
      {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
    </Button>
  )
}
