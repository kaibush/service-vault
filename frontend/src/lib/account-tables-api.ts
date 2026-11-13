import { request } from '@/lib/api'
import type { Meta } from '@/lib/workspace-api'

export type ColumnType =
  | 'text'
  | 'textarea'
  | 'password'
  | 'switch'
  | 'number'
  | 'date'
  | 'datetime'
  | 'url'
  | 'select'
  | 'multiselect'
  | 'project'
export type CellValue = string | number | boolean | string[] | null
export type AccountColumn = {
  id: string
  name: string
  type: ColumnType
  width: number
  hidden: boolean
  required: boolean
  options?: string[]
  default?: CellValue
}
export type AccountTable = Meta & {
  projectId: string
  name: string
  description: string
  columns: AccountColumn[]
  revision: number
}
export type TableInput = Pick<
  AccountTable,
  'name' | 'description' | 'columns' | 'revision' | 'projectId'
>
export type AccountRow = Meta & {
  revision: number
  values: Record<string, CellValue>
  secrets: Record<string, boolean>
}
export type TableData = { table: AccountTable; rows: AccountRow[] }
const path = (id: string) => `/api/account-tables/${encodeURIComponent(id)}`
export const projectTableId = (projectId: string) =>
  projectId ? `project:${projectId}` : 'default'
export const isPrimaryTable = (id: string) =>
  id === 'default' || id.startsWith('project:')
export const accountTablesApi = {
  list: () => request<{ tables: AccountTable[] }>('/api/account-tables'),
  rows: (id: string) => request<TableData>(`${path(id)}/rows`),
  saveTable: (id: string | undefined, body: TableInput) =>
    request<AccountTable>(id ? path(id) : '/api/account-tables', {
      method: id ? 'PUT' : 'POST',
      body,
    }),
  deleteTable: (table: AccountTable) =>
    request<void>(path(table.id), {
      method: 'DELETE',
      body: { revision: table.revision },
    }),
  saveRow: (
    table: AccountTable,
    row: AccountRow | undefined,
    values: Record<string, CellValue>,
  ) =>
    request<AccountRow>(`${path(table.id)}/rows${row ? `/${row.id}` : ''}`, {
      method: row ? 'PATCH' : 'POST',
      body: {
        values,
        revision: row?.revision ?? 0,
        tableRevision: table.revision,
      },
    }),
  deleteRow: (table: AccountTable, row: AccountRow) =>
    request<void>(`${path(table.id)}/rows/${row.id}`, {
      method: 'DELETE',
      body: { revision: row.revision },
    }),
  reveal: (tableId: string, rowId: string, columnId: string) =>
    request<{ value: string | null }>(`${path(tableId)}/rows/${rowId}/reveal`, {
      method: 'POST',
      body: { columnId },
    }),
}
