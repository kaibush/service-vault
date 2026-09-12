import { cn } from '@/lib/utils'

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground',
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
        <path d="M7 8.2A1.7 1.7 0 0 1 8.7 6.5h6.6A1.7 1.7 0 0 1 17 8.2V10.5H7V8.2Zm0 3.8h10v5.3A1.7 1.7 0 0 1 15.3 19H8.7A1.7 1.7 0 0 1 7 17.3V12Z" />
      </svg>
    </span>
  )
}
