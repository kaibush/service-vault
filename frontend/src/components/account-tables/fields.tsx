import {
  AlignLeft,
  CalendarDays,
  CalendarClock,
  Hash,
  KeyRound,
  Link,
  ListChecks,
  ListFilter,
  Folder,
  ToggleLeft,
  Type,
} from 'lucide-react'
import type {
  AccountColumn,
  CellValue,
  ColumnType,
} from '@/lib/account-tables-api'
import type { Project } from '@/lib/workspace-api'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldSet, FieldLegend } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export const fieldTypes = {
  text: { name: '文本', icon: Type },
  textarea: { name: '多行文本', icon: AlignLeft },
  password: { name: '密码', icon: KeyRound },
  switch: { name: '开关', icon: ToggleLeft },
  number: { name: '数字', icon: Hash },
  date: { name: '日期', icon: CalendarDays },
  datetime: { name: '日期时间', icon: CalendarClock },
  url: { name: '网址', icon: Link },
  select: { name: '单选', icon: ListFilter },
  multiselect: { name: '多选', icon: ListChecks },
  project: { name: '项目', icon: Folder },
} satisfies Record<ColumnType, { name: string; icon: typeof Type }>
export function newColumn(
  type: ColumnType = 'text',
  name?: string,
): AccountColumn {
  return {
    id: `f_${crypto.randomUUID().replaceAll('-', '')}`,
    name: name ?? fieldTypes[type].name,
    type,
    width: type === 'textarea' ? 260 : 200,
    hidden: false,
    required: false,
    options:
      type === 'select' || type === 'multiselect'
        ? ['待处理', '进行中', '已完成']
        : undefined,
  }
}
export function tableTemplate(template: string): AccountColumn[] {
  if (template === 'accounts')
    return [
      newColumn('text', '名称'),
      newColumn('text', '账号'),
      newColumn('password', '密码'),
      newColumn('switch', '已启用'),
      newColumn('url', '登录网址'),
      newColumn('textarea', '备注'),
    ]
  if (template === 'subscriptions')
    return [
      newColumn('text', '服务名称'),
      newColumn('text', '账号'),
      newColumn('password', '密码'),
      newColumn('date', '到期日期'),
      newColumn('number', '费用'),
      newColumn('switch', '自动续费'),
      {
        ...newColumn('select', '状态'),
        options: ['使用中', '已暂停', '已到期'],
      },
    ]
  return [newColumn('text', '名称')]
}
export function cellText(
  value: CellValue | undefined,
  column: AccountColumn,
  projects: Project[],
) {
  if (value == null || value === '') return ''
  if (column.type === 'project')
    return projects.find((p) => p.id === value)?.name ?? '项目已删除'
  if (typeof value === 'boolean') return value ? '开启' : '关闭'
  if (Array.isArray(value)) return value.join('、')
  return String(value).replace(column.type === 'datetime' ? 'T' : '\0', ' ')
}
export function FieldControl({
  column,
  value,
  onChange,
  projects,
  disabled,
  autoFocus,
  id,
  placeholder,
}: {
  column: AccountColumn
  value: CellValue | undefined
  onChange: (value: CellValue) => void
  projects: Project[]
  disabled?: boolean
  autoFocus?: boolean
  id?: string
  placeholder?: string
}) {
  if (column.type === 'switch')
    return (
      <div className="flex items-center">
        <Switch
          id={id}
          aria-label={column.name}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      </div>
    )
  if (column.type === 'select' || column.type === 'project') {
    const options =
      column.type === 'project'
        ? projects.map((p) => ({ value: p.id, label: p.name }))
        : (column.options ?? []).map((v) => ({ value: v, label: v }))
    // Prefix option values so arbitrary user options never collide with the clear action.
    return (
      <Select
        value={typeof value === 'string' && value ? `value:${value}` : 'empty'}
        onValueChange={(v) => onChange(v === 'empty' ? null : v.slice(6))}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-label={column.name} className="w-full">
          <SelectValue placeholder="请选择" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="empty">未填写</SelectItem>
            {options.map((o) => (
              <SelectItem key={o.value} value={`value:${o.value}`}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    )
  }
  if (column.type === 'multiselect')
    return (
      <FieldSet className="gap-2" disabled={disabled}>
        <FieldLegend className="sr-only">{column.name}</FieldLegend>
        {(column.options ?? []).map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={Array.isArray(value) && value.includes(option)}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...(Array.isArray(value) ? value : []), option]
                    : (Array.isArray(value) ? value : []).filter(
                        (v) => v !== option,
                      ),
                )
              }
            />
            {option}
          </label>
        ))}
      </FieldSet>
    )
  const props = {
    id,
    'aria-label': column.name,
    value: value == null ? '' : String(value),
    disabled,
    autoFocus,
    placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(
        column.type === 'number'
          ? e.target.value === ''
            ? null
            : Number(e.target.value)
          : e.target.value,
      ),
  }
  if (column.type === 'textarea') return <Textarea {...props} rows={3} />
  return (
    <Input
      {...props}
      type={
        column.type === 'password'
          ? 'password'
          : column.type === 'datetime'
            ? 'datetime-local'
            : ['number', 'date', 'url'].includes(column.type)
              ? column.type
              : 'text'
      }
      step={
        column.type === 'number' || column.type === 'datetime'
          ? 'any'
          : undefined
      }
      autoComplete="off"
    />
  )
}
