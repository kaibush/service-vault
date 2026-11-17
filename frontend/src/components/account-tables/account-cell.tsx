import { useEffect, useState, type MouseEvent } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  accountTablesApi,
  type AccountColumn,
  type AccountRow,
  type CellValue,
} from '@/lib/account-tables-api'
import type { Project } from '@/lib/workspace-api'
import { copyText } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { FieldControl, cellText } from './fields'

export function AccountCell({
  tableId,
  row,
  column,
  projects,
  disabled,
  onSave,
}: {
  tableId: string
  row: AccountRow
  column: AccountColumn
  projects: Project[]
  disabled: boolean
  onSave: (value: CellValue) => Promise<void>
}) {
  const value = row.values[column.id]
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<CellValue>(value ?? null)
  const [secret, setSecret] = useState<string>()
  const [revealing, setRevealing] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (secret === undefined) return
    const timeout = window.setTimeout(() => setSecret(undefined), 30000)
    const hide = () => {
      if (document.hidden) setSecret(undefined)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [secret])
  async function save(next: CellValue) {
    setError('')
    try {
      await onSave(next)
      setEditing(false)
      setSecret(undefined)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  if (editing)
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save(draft)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            setEditing(false)
            setError('')
          }
        }}
      >
        <FieldControl
          column={column}
          value={draft}
          onChange={setDraft}
          projects={projects}
          disabled={disabled}
          autoFocus
          placeholder={
            column.type === 'password'
              ? '输入新密码，留空并保存可清空'
              : undefined
          }
        />
        <div className="flex justify-end gap-1">
          <Button
            size="icon"
            className="size-7"
            variant="ghost"
            type="button"
            disabled={disabled}
            aria-label={`取消编辑 ${column.name}`}
            onClick={() => {
              setEditing(false)
              setError('')
            }}
          >
            <X />
          </Button>
          <Button
            size="icon"
            className="size-7"
            type="submit"
            disabled={disabled}
            aria-label={`保存 ${column.name}`}
          >
            {disabled ? <LoaderCircle className="animate-spin" /> : <Check />}
          </Button>
        </div>
        {error && (
          <p
            role="alert"
            className="whitespace-normal text-xs text-destructive"
          >
            {error}
          </p>
        )}
      </form>
    )
  const edit = () => {
    if (disabled) return
    setDraft(column.type === 'password' ? null : (value ?? null))
    setSecret(undefined)
    setEditing(true)
  }
  const editTriggerProps = {
    className:
      'flex min-h-8 min-w-0 flex-1 items-center rounded px-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
    disabled,
    title: `双击编辑 ${column.name}（也可按 Enter 或空格）`,
    onDoubleClick: edit,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      // Keyboard and assistive activation have no pointer click count.
      if (event.detail === 0) edit()
    },
  }
  if (column.type === 'switch')
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Switch
            aria-label={column.name}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(v) => void save(v)}
          />
          <span className="text-xs text-muted-foreground">
            {value === true ? '开启' : '关闭'}
          </span>
        </div>
        {error && (
          <p
            role="alert"
            className="whitespace-normal text-xs text-destructive"
          >
            {error}
          </p>
        )}
      </div>
    )
  if (column.type === 'password')
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`双击编辑 ${column.name}`}
          {...editTriggerProps}
        >
          <span className="truncate font-mono text-sm">
            {secret !== undefined
              ? secret || '空密码'
              : row.secrets[column.id]
                ? '••••••••'
                : '未设置'}
          </span>
        </button>
        {row.secrets[column.id] && (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={`${secret === undefined ? '查看' : '隐藏'} ${column.name}`}
            disabled={revealing}
            onClick={async () => {
              if (secret !== undefined) {
                setSecret(undefined)
                return
              }
              setRevealing(true)
              try {
                const result = await accountTablesApi.reveal(
                  tableId,
                  row.id,
                  column.id,
                )
                setSecret(result.value ?? '')
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setRevealing(false)
              }
            }}
          >
            {revealing ? (
              <LoaderCircle className="animate-spin" />
            ) : secret === undefined ? (
              <Eye />
            ) : (
              <EyeOff />
            )}
          </Button>
        )}
        {secret !== undefined && (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={`复制 ${column.name}`}
            onClick={() =>
              void copyText(secret)
                .then(() => toast.success('已复制'))
                .catch(() => toast.error('复制失败'))
            }
          >
            <Copy />
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          disabled={disabled}
          aria-label={`编辑 ${column.name}`}
          onClick={edit}
        >
          <Pencil />
        </Button>
      </div>
    )
  const display = cellText(value, column, projects)
  return (
    <div className="flex min-w-0 items-center gap-1">
      <button
        type="button"
        aria-label={`编辑 ${column.name}${display ? `：${display}` : ''}`}
        {...editTriggerProps}
      >
        {Array.isArray(value) ? (
          <span className="flex flex-wrap gap-1">
            {value.map((v) => (
              <Badge key={v} variant="secondary">
                {v}
              </Badge>
            ))}
            {!value.length && <span className="text-muted-foreground">—</span>}
          </span>
        ) : column.type === 'select' && display ? (
          <Badge variant="secondary">{display}</Badge>
        ) : (
          <span
            className={
              column.type === 'textarea'
                ? 'line-clamp-3 whitespace-pre-wrap break-words'
                : 'truncate'
            }
          >
            {display || <span className="text-muted-foreground">—</span>}
          </span>
        )}
      </button>
      {column.type === 'url' &&
        typeof value === 'string' &&
        /^https?:\/\//i.test(value) && (
          <Button asChild size="icon" variant="ghost" className="size-7">
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              aria-label={`打开 ${column.name}`}
            >
              <ExternalLink />
            </a>
          </Button>
        )}
      {column.type === 'text' && display && (
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={`复制 ${column.name}`}
          onClick={() =>
            void copyText(display)
              .then(() => toast.success('已复制'))
              .catch(() => toast.error('复制失败'))
          }
        >
          <Copy />
        </Button>
      )}
    </div>
  )
}
