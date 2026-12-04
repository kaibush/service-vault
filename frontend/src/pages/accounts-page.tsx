import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns3,
  GripVertical,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { workspaceApi, type Project } from '@/lib/workspace-api'
import {
  accountTablesApi,
  projectTableId,
  isPrimaryTable,
  type AccountRow,
  type CellValue,
  type TableData,
  type TableInput,
} from '@/lib/account-tables-api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/empty-state'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { TableBuilder } from '@/components/account-tables/table-builder'
import { ProjectEditor } from '@/components/project-editor'
import { RecordEditor } from '@/components/account-tables/record-editor'
import { AccountCell } from '@/components/account-tables/account-cell'
import { AccountImport } from '@/components/account-tables/legacy-import'
import { cellText, fieldTypes } from '@/components/account-tables/fields'

export function AccountsPage() {
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const tables = useQuery({
    queryKey: ['account-tables'],
    queryFn: accountTablesApi.list,
  })
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: workspaceApi.projects,
  })
  const [creating, setCreating] = useState(false)
  const [creatingProject, setCreatingProject] = useState(false)
  const allTables = tables.data?.tables ?? []
  const requestedProject = params.get('project')
  const projectId =
    requestedProject === 'none' || requestedProject === 'all'
      ? ''
      : (requestedProject ??
        allTables.find((t) => t.id === params.get('table'))?.projectId ??
        projects.data?.projects[0]?.id ??
        '')
  const primaryId = projectTableId(projectId)
  const selected = params.get('table') || primaryId
  const projectName = projects.data?.projects.find(
    (p) => p.id === projectId,
  )?.name
  const validProject = !projectId || !!projectName
  const selectProject = (id: string) => setParams({ project: id || 'none' })
  const select = (id: string) =>
    setParams({
      project: projectId || 'none',
      ...(id === primaryId ? {} : { table: id }),
    })
  const items = allTables.filter((t) => (t.projectId || '') === projectId)
  return (
    <div className="page-shell flex min-w-0 flex-col gap-5">
      <div className="page-header">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="page-title">账号与密码</h1>
            <Badge variant="secondary">按项目独立编排</Badge>
          </div>
          <p className="page-description">
            每个项目单独设置列、字段类型和顺序，项目之间互不影响。
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setCreatingProject(true)}>
            <Plus data-icon="inline-start" />
            新建项目
          </Button>
          <Button
            disabled={!validProject || tables.isPending || projects.isPending}
            onClick={() => setCreating(true)}
          >
            <Plus data-icon="inline-start" />
            新建表格
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium" id="account-project-label">
          当前项目
        </span>
        <Select
          value={projectId || 'none'}
          onValueChange={(id) => selectProject(id === 'none' ? '' : id)}
        >
          <SelectTrigger
            aria-labelledby="account-project-label"
            className="w-56 max-w-full"
          >
            <SelectValue placeholder="选择项目" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {projects.data?.projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
              <SelectItem value="none">未分配项目</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button asChild variant="ghost" size="sm">
          <Link to="/projects">管理项目</Link>
        </Button>
      </div>
      {tables.isPending || projects.isPending ? (
        <Skeleton className="h-80" />
      ) : tables.isError || projects.isError ? (
        <EmptyState
          title="无法读取表格"
          description={
            tables.error?.message ?? projects.error?.message ?? '请重试'
          }
          action={
            <Button
              onClick={() => {
                void tables.refetch()
                void projects.refetch()
              }}
            >
              重试
            </Button>
          }
        />
      ) : !validProject ? (
        <EmptyState
          title="项目已不存在"
          description="请选择其他项目，或新建一个项目。"
        />
      ) : (
        <Tabs value={selected} onValueChange={select} className="min-w-0 gap-4">
          <div className="flex min-w-0 items-center gap-3 border-b pb-2">
            <div className="min-w-0 flex-1 overflow-x-auto">
              <TabsList variant="line" aria-label="账号表格">
                {[...items]
                  .sort((a, b) =>
                    a.id === primaryId
                      ? -1
                      : b.id === primaryId
                        ? 1
                        : a.createdAt - b.createdAt,
                  )
                  .map((t) => (
                    <TabsTrigger key={t.id} value={t.id}>
                      <Table2 />
                      <span className="max-w-44 truncate">{t.name}</span>
                    </TabsTrigger>
                  ))}
              </TabsList>
            </div>
            <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground lg:flex">
              <ShieldCheck className="size-3.5" />
              加密保存
            </span>
          </div>
          {items.some((t) => t.id === selected) ? (
            <TabsContent value={selected} className="min-w-0">
              <AccountTableView
                key={selected}
                id={selected}
                projects={projects.data?.projects ?? []}
                onDeleted={() => select(primaryId)}
              />
            </TabsContent>
          ) : (
            <EmptyState
              title="表格已不存在"
              description="请选择当前项目的其他表格或新建一张表。"
              action={
                <Button onClick={() => select(primaryId)}>
                  返回项目账号表
                </Button>
              }
            />
          )}
        </Tabs>
      )}
      {creating && (
        <TableBuilder
          key={projectId}
          projectId={projectId}
          projects={projects.data?.projects ?? []}
          onClose={() => setCreating(false)}
          onSave={async (input) => {
            const table = await accountTablesApi.saveTable(undefined, input)
            await client.invalidateQueries({ queryKey: ['account-tables'] })
            select(table.id)
            toast.success('表格已创建，开始添加记录吧')
          }}
        />
      )}
      {creatingProject && (
        <ProjectEditor
          onClose={() => setCreatingProject(false)}
          onSaved={(project) => selectProject(project.id)}
        />
      )}
    </div>
  )
}
function AccountTableView({
  id,
  projects,
  onDeleted,
}: {
  id: string
  projects: Project[]
  onDeleted: () => void
}) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['account-rows', id],
    queryFn: () => accountTablesApi.rows(id),
  })
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<{ id: string; direction: 'asc' | 'desc' }>()
  const [page, setPage] = useState(1)
  const [selectedRowId, setSelectedRowId] = useState<string>()
  const [builder, setBuilder] = useState<{ column?: string; add?: boolean }>()
  const [editor, setEditor] = useState<{ row?: AccountRow }>()
  const [importing, setImporting] = useState(false)
  const [remove, setRemove] = useState<AccountRow | 'table'>()
  const [deleting, setDeleting] = useState(false)
  const [savingSchema, setSavingSchema] = useState(false)
  const [dragged, setDragged] = useState<string>()
  const busyRows = useRef(new Set<string>())
  const [pendingRows, setPendingRows] = useState(new Set<string>())
  const [saved, setSaved] = useState(false)
  const table = query.data?.table
  const columns = table?.columns ?? []
  const items = useMemo(() => {
    if (!query.data) return []
    const columns = query.data.table.columns.filter(
      (c) => c.type !== 'password',
    )
    const needle = search.toLocaleLowerCase()
    const result = query.data.rows.filter(
      (row) =>
        !needle ||
        columns.some((c) =>
          cellText(row.values[c.id], c, projects)
            .toLocaleLowerCase()
            .includes(needle),
        ),
    )
    const col = columns.find((c) => c.id === sort?.id)
    if (col && sort)
      result.sort((a, b) => {
        const av = a.values[col.id],
          bv = b.values[col.id]
        const value =
          col.type === 'number'
            ? Number(av ?? -Infinity) - Number(bv ?? -Infinity)
            : col.type === 'switch'
              ? Number(av === true) - Number(bv === true)
              : cellText(av, col, projects).localeCompare(
                  cellText(bv, col, projects),
                  'zh-CN',
                  { numeric: true },
                )
        return sort.direction === 'asc' ? value : -value
      })
    return result
  }, [query.data, search, sort, projects])
  const pages = Math.max(1, Math.ceil(items.length / 50))
  const current = Math.min(page, pages)
  const visible = columns.filter((c) => !c.hidden)
  async function saveSchema(value: TableInput) {
    if (!table) return
    setSavingSchema(true)
    try {
      await accountTablesApi.saveTable(table.id, value)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['account-rows', id] }),
        client.invalidateQueries({ queryKey: ['account-tables'] }),
        client.invalidateQueries({ queryKey: ['accounts'] }),
      ])
      toast.success('表格编排已保存')
    } catch (e) {
      await query.refetch()
      throw e
    } finally {
      setSavingSchema(false)
    }
  }
  async function saveRow(
    row: AccountRow | undefined,
    values: Record<string, CellValue>,
  ) {
    if (!table) return
    const key = row?.id ?? 'new'
    if (busyRows.current.has(key)) throw new Error('正在保存这条记录，请稍候')
    busyRows.current.add(key)
    setPendingRows(new Set(busyRows.current))
    setSaved(false)
    try {
      const updated = await accountTablesApi.saveRow(table, row, values)
      client.setQueryData<TableData>(['account-rows', id], (old) =>
        old
          ? {
              ...old,
              rows: row
                ? old.rows.map((r) => (r.id === updated.id ? updated : r))
                : [updated, ...old.rows],
            }
          : old,
      )
      setSaved(true)
      void client.invalidateQueries({ queryKey: ['accounts'] })
    } catch (e) {
      toast.error((e as Error).message)
      await query.refetch()
      throw e
    } finally {
      busyRows.current.delete(key)
      setPendingRows(new Set(busyRows.current))
    }
  }
  if (query.isPending) return <Skeleton className="h-80" />
  if (query.isError || !table)
    return (
      <EmptyState
        title="无法读取记录"
        description={query.error?.message ?? '表格不存在'}
        action={<Button onClick={() => void query.refetch()}>重试</Button>}
      />
    )
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-start justify-between gap-3 p-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Table2 className="size-5" />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="truncate font-semibold">{table.name}</h2>
              <p className="max-w-2xl text-sm text-muted-foreground">
                {table.description || '添加记录，或编排列来组织你的信息。'}
              </p>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="表格操作">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => setBuilder({})}>
                  <Pencil />
                  表格设置
                </DropdownMenuItem>
                {isPrimaryTable(id) && (
                  <DropdownMenuItem onSelect={() => setImporting(true)}>
                    <Upload />
                    导入 CSV / JSON
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/projects">管理项目</Link>
                </DropdownMenuItem>
                {!isPrimaryTable(id) && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setRemove('table')}
                    >
                      <Trash2 />
                      删除表格
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="搜索表格"
              placeholder="搜索表格内容…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          </InputGroup>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <ArrowUpDown data-icon="inline-start" />
                {sort && columns.some((c) => c.id === sort.id)
                  ? columns.find((c) => c.id === sort.id)?.name
                  : '排序'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => setSort(undefined)}>
                  默认顺序
                </DropdownMenuItem>
                {columns
                  .filter((c) => c.type !== 'password')
                  .map((c) => (
                    <DropdownMenuItem
                      key={c.id}
                      onSelect={() =>
                        setSort({
                          id: c.id,
                          direction:
                            sort?.id === c.id && sort.direction === 'asc'
                              ? 'desc'
                              : 'asc',
                        })
                      }
                    >
                      {c.name}
                      {sort?.id === c.id &&
                        (sort.direction === 'asc' ? (
                          <ArrowUp />
                        ) : (
                          <ArrowDown />
                        ))}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto flex items-center gap-2">
            <Button
              aria-label="编排列"
              variant="outline"
              disabled={savingSchema || pendingRows.size > 0}
              onClick={() => setBuilder({})}
            >
              <Columns3 data-icon="inline-start" />
              编排列
              {columns.some((c) => c.hidden) && (
                <span>· {columns.filter((c) => c.hidden).length} 列隐藏</span>
              )}
            </Button>
            <Button disabled={savingSchema} onClick={() => setEditor({})}>
              <Plus data-icon="inline-start" />
              新增记录
            </Button>
          </div>
        </div>
        <Table
          className="table-fixed"
          style={{
            minWidth: visible.reduce((sum, c) => sum + c.width, 0) + 120,
          }}
        >
          <colgroup>
            <col style={{ width: 52 }} />
            {visible.map((c) => (
              <col key={c.id} style={{ width: c.width }} />
            ))}
            <col style={{ width: 68 }} />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead className="text-center">#</TableHead>
              {visible.map((c) => {
                const Icon = fieldTypes[c.type].icon
                return (
                  <TableHead
                    key={c.id}
                    draggable={!savingSchema && pendingRows.size === 0}
                    onDragStart={(e) => {
                      setDragged(c.id)
                      e.dataTransfer.setData('text/plain', c.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnd={() => setDragged(undefined)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (!dragged || dragged === c.id || savingSchema) return
                      const reordered = [...columns]
                      const from = reordered.findIndex((c) => c.id === dragged)
                      const to = reordered.findIndex((col) => col.id === c.id)
                      if (from < 0 || to < 0) return
                      reordered.splice(to, 0, reordered.splice(from, 1)[0])
                      setDragged(undefined)
                      void saveSchema({ ...table, columns: reordered }).catch(
                        (e) => toast.error(e.message),
                      )
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-1">
                      <GripVertical className="size-3 shrink-0 cursor-grab text-muted-foreground" />
                      <Button
                        variant="ghost"
                        className="min-w-0 flex-1 justify-start"
                        onClick={() => setBuilder({ column: c.id })}
                        disabled={savingSchema || pendingRows.size > 0}
                        aria-label={`配置 ${c.name}`}
                      >
                        <Icon data-icon="inline-start" />
                        <span className="truncate">
                          {c.name}
                          {c.required && ' *'}
                        </span>
                      </Button>
                      {sort?.id === c.id &&
                        (sort.direction === 'asc' ? (
                          <ArrowUp className="size-3" />
                        ) : (
                          <ArrowDown className="size-3" />
                        ))}
                    </div>
                  </TableHead>
                )
              })}
              <TableHead>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="添加新列"
                  disabled={
                    savingSchema ||
                    pendingRows.size > 0 ||
                    columns.length >= 100
                  }
                  onClick={() => setBuilder({ add: true })}
                >
                  <Plus />
                </Button>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.slice((current - 1) * 50, current * 50).map((row, index) => (
              <TableRow
                key={row.id}
                data-state={selectedRowId === row.id ? 'selected' : undefined}
                onClickCapture={() => setSelectedRowId(row.id)}
                onFocusCapture={() => setSelectedRowId(row.id)}
              >
                <TableCell className="text-center text-xs text-muted-foreground">
                  {(current - 1) * 50 + index + 1}
                </TableCell>
                {visible.map((c) => (
                  <TableCell key={c.id}>
                    <AccountCell
                      key={`${row.revision}-${table.revision}`}
                      tableId={id}
                      row={row}
                      column={c}
                      projects={projects}
                      disabled={savingSchema || pendingRows.has(row.id)}
                      onSave={(value) => saveRow(row, { [c.id]: value })}
                    />
                  </TableCell>
                ))}
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`记录 ${index + 1} 操作`}
                        disabled={pendingRows.has(row.id)}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        <DropdownMenuItem onSelect={() => setEditor({ row })}>
                          <Pencil />
                          编辑记录
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => setRemove(row)}
                        >
                          <Trash2 />
                          删除记录
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!items.length && (
          <EmptyState
            icon={<Table2 />}
            title={search ? '没有匹配的记录' : '这张表，等你来填写'}
            description={
              search
                ? '试试其他关键词或清除搜索。'
                : '先编排列，定义你需要的信息；再添加第一条记录。'
            }
            action={
              search ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('')
                  }}
                >
                  清除筛选
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setEditor({})}>
                  <Plus data-icon="inline-start" />
                  新增记录
                </Button>
              )
            }
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
          <span>
            共 {query.data.rows.length} 条记录
            {items.length !== query.data.rows.length &&
              ` · 筛选出 ${items.length} 条`}{' '}
            · {columns.length} 列
          </span>
          <span className="flex items-center gap-1.5" role="status">
            {pendingRows.size || savingSchema ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" />
                保存中…
              </>
            ) : saved ? (
              <>
                <Check className="size-3.5" />
                已保存
              </>
            ) : (
              '点击单元格编辑 · 拖动表头排序'
            )}
          </span>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>密码按需查看，30 秒后自动隐藏。</span>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              上一页
            </Button>
            <span>
              {current} / {pages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={current >= pages}
              onClick={() => setPage(current + 1)}
            >
              下一页
            </Button>
          </div>
        )}
      </div>
      {builder && (
        <TableBuilder
          table={table}
          initialColumn={builder.column}
          addColumn={builder.add}
          projects={projects}
          onClose={() => setBuilder(undefined)}
          onSave={saveSchema}
        />
      )}
      {editor && (
        <RecordEditor
          table={table}
          row={editor.row}
          projects={projects}
          onClose={() => setEditor(undefined)}
          onSave={(values) => saveRow(editor.row, values)}
        />
      )}
      {importing && (
        <AccountImport
          projectId={table.projectId}
          projects={projects}
          onClose={() => setImporting(false)}
        />
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(v) => !v && !deleting && setRemove(undefined)}
        title={remove === 'table' ? '删除这张表格？' : '删除这条记录？'}
        description={
          remove === 'table'
            ? `将永久删除「${table.name}」及其中的 ${query.data.rows.length} 条记录和密码。`
            : '将永久删除这条记录的所有字段和密码。'
        }
        confirmText={remove === 'table' ? '删除表格' : '删除记录'}
        destructive
        loading={deleting}
        onConfirm={async () => {
          if (!remove) return
          setDeleting(true)
          try {
            if (remove === 'table') {
              await accountTablesApi.deleteTable(table)
              await client.invalidateQueries({ queryKey: ['account-tables'] })
              client.removeQueries({ queryKey: ['account-rows', id] })
              onDeleted()
            } else {
              await accountTablesApi.deleteRow(table, remove)
              await query.refetch()
            }
            setRemove(undefined)
            toast.success('已删除')
          } catch (e) {
            toast.error((e as Error).message)
            await query.refetch()
          } finally {
            setDeleting(false)
          }
        }}
      />
    </div>
  )
}
