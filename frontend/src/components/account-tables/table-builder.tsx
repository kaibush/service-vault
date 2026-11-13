import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  EyeOff,
  GripVertical,
  LoaderCircle,
  Plus,
  Trash2,
} from 'lucide-react'
import type {
  AccountColumn,
  AccountTable,
  CellValue,
  ColumnType,
  TableInput,
} from '@/lib/account-tables-api'
import type { Project } from '@/lib/workspace-api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from '@/components/ui/field'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { fieldTypes, FieldControl, newColumn, tableTemplate } from './fields'

export function TableBuilder({
  table,
  initialColumn,
  addColumn = false,
  projects,
  projectId = table?.projectId ?? '',
  onClose,
  onSave,
}: {
  table?: AccountTable
  initialColumn?: string
  addColumn?: boolean
  projects: Project[]
  projectId?: string
  onClose: () => void
  onSave: (value: TableInput) => Promise<void>
}) {
  const [draft, setDraft] = useState<TableInput>(() =>
    table
      ? {
          name: table.name,
          description: table.description,
          columns: [
            ...structuredClone(table.columns),
            ...(addColumn ? [newColumn()] : []),
          ],
          revision: table.revision,
          projectId: table.projectId,
        }
      : {
          name: '',
          description: '',
          columns: tableTemplate('accounts'),
          revision: 0,
          projectId,
        },
  )
  const [selected, setSelected] = useState(
    addColumn
      ? draft.columns.at(-1)?.id
      : (initialColumn ?? draft.columns[0]?.id),
  )
  const [template, setTemplate] = useState('accounts')
  const [dragged, setDragged] = useState<string>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const settings = useRef<HTMLDivElement>(null)
  function scrollToSettings() {
    if (window.matchMedia('(max-width: 639px)').matches)
      settings.current?.scrollIntoView({ block: 'start' })
  }
  function selectColumn(id: string) {
    setSelected(id)
    window.requestAnimationFrame(scrollToSettings)
  }
  useEffect(() => {
    if (!initialColumn && !addColumn) return
    const frame = window.requestAnimationFrame(scrollToSettings)
    return () => window.cancelAnimationFrame(frame)
  }, [initialColumn, addColumn])
  const column = draft.columns.find((c) => c.id === selected)
  const deleted =
    table?.columns.filter((c) => !draft.columns.some((n) => n.id === c.id)) ??
    []
  const patch = (value: Partial<AccountColumn>) =>
    setDraft((old) => ({
      ...old,
      columns: old.columns.map((c) =>
        c.id === selected ? { ...c, ...value } : c,
      ),
    }))
  const move = (id: string, index: number) =>
    setDraft((old) => {
      const columns = [...old.columns]
      const from = columns.findIndex((c) => c.id === id)
      if (from < 0 || index < 0 || index >= columns.length) return old
      columns.splice(index, 0, columns.splice(from, 1)[0])
      return { ...old, columns }
    })
  async function save() {
    setPending(true)
    setError('')
    setConfirm(false)
    try {
      await onSave(draft)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:w-[900px] sm:max-w-[calc(100vw-3rem)] sm:p-0">
        <DialogHeader className="p-6 pb-4">
          <DialogTitle>{table ? '编排表格' : '新建表格'}</DialogTitle>
          <DialogDescription>
            {projectId
              ? `「${projects.find((p) => p.id === projectId)?.name ?? '当前项目'}」的独立列配置。`
              : '未分配项目的表格配置。'}
            拖动排列字段，设置列类型和填写规则，修改只影响当前表格。
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pb-6">
          {!table && (
            <ToggleGroup
              type="single"
              value={template}
              variant="outline"
              onValueChange={(v) => {
                if (!v) return
                setTemplate(v)
                const columns = tableTemplate(v)
                setDraft((old) => ({ ...old, columns }))
                setSelected(columns[0].id)
              }}
              aria-label="表格模板"
            >
              <ToggleGroupItem value="accounts">账号管理</ToggleGroupItem>
              <ToggleGroupItem value="subscriptions">订阅管理</ToggleGroupItem>
              <ToggleGroupItem value="blank">空白表格</ToggleGroupItem>
            </ToggleGroup>
          )}
          <FieldGroup className="gap-4 sm:flex-row">
            <Field className="sm:w-1/3">
              <FieldLabel htmlFor="table-name">表格名称</FieldLabel>
              <Input
                id="table-name"
                autoFocus={!table}
                maxLength={120}
                value={draft.name}
                placeholder="例如：社交账号、云服务、订阅管理"
                onChange={(e) =>
                  setDraft((old) => ({ ...old, name: e.target.value }))
                }
              />
            </Field>
            <Field className="sm:flex-1">
              <FieldLabel htmlFor="table-description">说明</FieldLabel>
              <Input
                id="table-description"
                value={draft.description}
                placeholder="这张表用来管理什么？（选填）"
                onChange={(e) =>
                  setDraft((old) => ({ ...old, description: e.target.value }))
                }
              />
            </Field>
          </FieldGroup>
          <Separator />
          <div className="grid min-h-0 gap-5 sm:grid-cols-[260px_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">
                  字段 · {draft.columns.length}
                </span>
                <span className="text-xs text-muted-foreground">
                  拖动调整顺序
                </span>
              </div>
              <div
                className="flex max-h-72 flex-col gap-1 overflow-y-auto sm:max-h-[420px]"
                aria-label="列顺序"
              >
                {draft.columns.map((c, i) => {
                  const Icon = fieldTypes[c.type].icon
                  return (
                    <div
                      key={c.id}
                      draggable={!pending}
                      onDragStart={(e) => {
                        setDragged(c.id)
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', c.id)
                      }}
                      onDragEnd={() => setDragged(undefined)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragged) move(dragged, i)
                        setDragged(undefined)
                      }}
                      className={cn(
                        'flex items-center gap-1 rounded-lg border p-1',
                        c.id === selected
                          ? 'border-primary bg-primary/5'
                          : 'border-transparent',
                        dragged === c.id && 'opacity-50',
                      )}
                    >
                      <GripVertical
                        className="size-4 shrink-0 cursor-grab text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Button
                        variant="ghost"
                        className="min-w-0 flex-1 justify-start"
                        onClick={() => selectColumn(c.id)}
                        aria-pressed={c.id === selected}
                      >
                        <Icon data-icon="inline-start" />
                        <span className="truncate">{c.name || '未命名列'}</span>
                        {c.hidden && <EyeOff data-icon="inline-end" />}
                      </Button>
                      <div className="flex">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={`上移 ${c.name}`}
                          disabled={i === 0}
                          onClick={() => move(c.id, i - 1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          aria-label={`下移 ${c.name}`}
                          disabled={i === draft.columns.length - 1}
                          onClick={() => move(c.id, i + 1)}
                        >
                          <ArrowDown />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    disabled={draft.columns.length >= 100}
                  >
                    <Plus data-icon="inline-start" />
                    添加列
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuGroup>
                    {Object.entries(fieldTypes).map(([type, info]) => (
                      <DropdownMenuItem
                        key={type}
                        onSelect={() => {
                          const c = newColumn(type as ColumnType)
                          setDraft((old) => ({
                            ...old,
                            columns: [...old.columns, c],
                          }))
                          selectColumn(c.id)
                        }}
                      >
                        <info.icon />
                        {info.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {column && (
              <div
                ref={settings}
                className="flex min-w-0 scroll-mt-3 flex-col gap-5 rounded-xl border bg-card p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">字段设置</span>
                  <Badge variant="secondary">
                    {fieldTypes[column.type].name}
                  </Badge>
                </div>
                <FieldGroup className="gap-4">
                  <Field>
                    <FieldLabel htmlFor="column-name">列名称</FieldLabel>
                    <Input
                      id="column-name"
                      maxLength={80}
                      value={column.name}
                      onChange={(e) => patch({ name: e.target.value })}
                    />
                  </Field>
                  <FieldGroup className="gap-4 sm:flex-row">
                    <Field className="sm:flex-1">
                      <FieldLabel htmlFor="column-type">单元格组件</FieldLabel>
                      <Select
                        value={column.type}
                        onValueChange={(v) =>
                          patch({
                            type: v as ColumnType,
                            default: null,
                            options:
                              v === 'select' || v === 'multiselect'
                                ? (column.options ?? [
                                    '待处理',
                                    '进行中',
                                    '已完成',
                                  ])
                                : undefined,
                          })
                        }
                      >
                        <SelectTrigger id="column-type" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {Object.entries(fieldTypes).map(([type, info]) => (
                              <SelectItem key={type} value={type}>
                                <info.icon />
                                {info.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field className="sm:w-32">
                      <FieldLabel htmlFor="column-width">列宽（px）</FieldLabel>
                      <Input
                        id="column-width"
                        type="number"
                        min={120}
                        max={600}
                        step={10}
                        value={column.width}
                        onChange={(e) =>
                          patch({ width: Number(e.target.value) })
                        }
                      />
                    </Field>
                  </FieldGroup>
                  {(column.type === 'select' ||
                    column.type === 'multiselect') && (
                    <Field>
                      <FieldLabel htmlFor="column-options">选项</FieldLabel>
                      <Textarea
                        id="column-options"
                        rows={3}
                        value={(column.options ?? []).join('\n')}
                        onChange={(e) =>
                          patch({ options: e.target.value.split('\n') })
                        }
                      />
                      <FieldDescription>
                        每行一个选项。删除已使用的选项前，请先修改对应记录。
                      </FieldDescription>
                    </Field>
                  )}
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="column-required">必填</FieldLabel>
                    <Switch
                      id="column-required"
                      checked={column.required}
                      onCheckedChange={(v) => patch({ required: v })}
                    />
                  </Field>
                  <Field orientation="horizontal">
                    <FieldLabel htmlFor="column-visible">
                      在表格中显示
                    </FieldLabel>
                    <Switch
                      id="column-visible"
                      checked={!column.hidden}
                      onCheckedChange={(v) => patch({ hidden: !v })}
                    />
                  </Field>
                  {column.type !== 'password' && (
                    <Field>
                      <FieldLabel htmlFor="column-default">默认值</FieldLabel>
                      <FieldControl
                        id="column-default"
                        column={{ ...column, name: '默认值' }}
                        value={column.default}
                        onChange={(v) => patch({ default: v })}
                        projects={projects}
                      />
                      <FieldDescription>
                        用于新增记录和新增列，不覆盖已有值。
                      </FieldDescription>
                    </Field>
                  )}
                  {column.type === 'password' && (
                    <FieldDescription>
                      密码加密保存，列表中默认隐藏；已有密码不能直接改为公开类型。
                    </FieldDescription>
                  )}
                </FieldGroup>
                <Separator />
                <FieldPreview
                  key={`${column.id}-${column.type}`}
                  column={column}
                  projects={projects}
                />
                <Button
                  variant="destructive"
                  className="self-start"
                  disabled={draft.columns.length <= 1}
                  onClick={() => {
                    const columns = draft.columns.filter(
                      (c) => c.id !== column.id,
                    )
                    setDraft((old) => ({ ...old, columns }))
                    setSelected(columns[0]?.id)
                  }}
                >
                  <Trash2 data-icon="inline-start" />
                  删除此列
                </Button>
              </div>
            )}
          </div>
          {deleted.length > 0 && (
            <Alert variant="destructive">
              <AlertDescription>
                保存后将删除 {deleted.map((c) => `「${c.name}」`).join('、')}{' '}
                及其所有单元格数据。只想暂时收起，可以关闭“在表格中显示”。
              </AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="border-t p-4">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            取消
          </Button>
          <Button
            disabled={pending || !draft.name.trim()}
            onClick={() => (deleted.length ? setConfirm(true) : void save())}
          >
            {pending && <LoaderCircle className="animate-spin" />}
            {table ? '保存编排' : '创建表格'}
          </Button>
        </DialogFooter>
      </DialogContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="删除列及其数据？"
        description={`将永久删除 ${deleted.map((c) => `「${c.name}」`).join('、')} 的全部数据，其他编排也会同时保存。`}
        confirmText="确认保存并删除"
        destructive
        onConfirm={() => void save()}
      />
    </Dialog>
  )
}
function FieldPreview({
  column,
  projects,
}: {
  column: AccountColumn
  projects: Project[]
}) {
  const [value, setValue] = useState<CellValue>(column.default ?? null)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">组件预览 · 可以试填</p>
      <FieldControl
        column={{ ...column, name: `${column.name}预览` }}
        value={value}
        onChange={setValue}
        projects={projects}
      />
    </div>
  )
}
