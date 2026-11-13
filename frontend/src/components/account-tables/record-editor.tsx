import { useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type {
  AccountTable,
  AccountRow,
  CellValue,
} from '@/lib/account-tables-api'
import type { Project } from '@/lib/workspace-api'
import { Button } from '@/components/ui/button'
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
} from '@/components/ui/dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { FieldControl } from './fields'

export function RecordEditor({
  table,
  row,
  projects,
  onClose,
  onSave,
}: {
  table: AccountTable
  row?: AccountRow
  projects: Project[]
  onClose: () => void
  onSave: (values: Record<string, CellValue>) => Promise<void>
}) {
  const [values, setValues] = useState<Record<string, CellValue>>(() => {
    if (row) return { ...row.values }
    return Object.fromEntries(
      table.columns
        .filter((c) => c.default != null || c.type === 'switch')
        .map((c) => [c.id, c.default ?? false]),
    )
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{row ? '编辑记录' : '新增记录'}</DialogTitle>
          <DialogDescription>
            {table.name} · 字段随表格编排自动更新。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            setPending(true)
            setError('')
            try {
              await onSave(values)
              onClose()
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setPending(false)
            }
          }}
        >
          <FieldGroup className="gap-5">
            {table.columns.map((column) => (
              <Field key={column.id}>
                <FieldLabel htmlFor={`record-${column.id}`}>
                  {column.name}
                  {column.required && ' *'}
                  {column.hidden && '（表格中已隐藏）'}
                </FieldLabel>
                <FieldControl
                  id={`record-${column.id}`}
                  column={column}
                  value={values[column.id]}
                  projects={projects}
                  disabled={pending}
                  onChange={(v) =>
                    setValues((old) => ({ ...old, [column.id]: v }))
                  }
                  placeholder={
                    column.type === 'password' && row?.secrets[column.id]
                      ? '已保存密码，不修改则保留'
                      : undefined
                  }
                />
                {column.type === 'password' && row?.secrets[column.id] && (
                  <div className="flex items-center justify-between gap-2">
                    <FieldDescription>
                      {column.id in values
                        ? values[column.id]
                          ? '将替换已保存的密码。'
                          : '保存后将清空密码。'
                        : '未填写时保留原密码。'}
                    </FieldDescription>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        setValues((old) => {
                          if (column.id in old) {
                            const next = { ...old }
                            delete next[column.id]
                            return next
                          }
                          return { ...old, [column.id]: null }
                        })
                      }
                    >
                      {column.id in values ? '保留原密码' : '清空密码'}
                    </Button>
                  </div>
                )}
              </Field>
            ))}
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              取消
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <LoaderCircle className="animate-spin" />}保存记录
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
