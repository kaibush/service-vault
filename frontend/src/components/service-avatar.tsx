import { useState } from 'react'
import { cn, initialsFromTitle, originFromUrl } from '@/lib/utils'

const sizes = {
  sm: 'size-7 rounded-md text-xs',
  md: 'size-9 rounded-md text-xs',
  lg: 'size-11 rounded-lg text-sm',
  xl: 'size-12 rounded-lg text-sm',
}

export function ServiceAvatar({
  title,
  url,
  className,
  size = 'md',
}: {
  title: string
  url?: string
  className?: string
  size?: keyof typeof sizes
}) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const origin = originFromUrl(url ?? '')
  const favicon = origin && !failed ? `${origin}/favicon.ico` : ''

  return (
    <span
      className={cn(
        'relative inline-grid shrink-0 place-items-center bg-muted font-semibold tracking-tight text-muted-foreground ring-1 ring-border',
        sizes[size],
        className,
      )}
      aria-hidden
    >
      {!loaded && initialsFromTitle(title)}
      {favicon ? (
        <img
          src={favicon}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-1 size-[calc(100%-0.5rem)] rounded-[inherit] bg-card object-contain"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : null}
    </span>
  )
}
