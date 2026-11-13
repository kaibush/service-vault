import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, Upload, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import {
  workspaceApi,
  type Project,
  type ImportInput,
  type ImportResult,
} from '@/lib/workspace-api'
import { downloadFile } from '@/lib/preferences'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from '@/components/ui/field'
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert, AlertDescription } from '@/components/ui/alert'
export function AccountImport({
  projects,
  projectId = '',
  onClose,
}: {
  projects: Project[]
  projectId?: string
  onClose: () => void
}) {
  const client = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState<ImportInput>({
    format: 'csv',
    content: '',
    commit: false,
    projectId,
    skipDuplicates: true,
  })
  const [preview, setPreview] = useState<ImportResult>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const update = (v: Partial<ImportInput>) => {
    setInput((old) => ({ ...old, ...v }))
    setPreview(undefined)
    setError('')
  }
  async function run(commit: boolean) {
    setPending(true)
    setError('')
    try {
      const result = await workspaceApi.importAccounts({ ...input, commit })
      if (commit) {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['accounts'] }),
          client.invalidateQueries({ queryKey: ['account-rows'] }),
          client.invalidateQueries({ queryKey: ['account-tables'] }),
          client.invalidateQueries({ queryKey: ['projects'] }),
        ])
        toast.success(
          `已导入 ${result.imported} 条，跳过 ${result.skipped} 条重复账号`,
        )
        onClose()
      } else setPreview(result)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>批量导入账号</DialogTitle>
          <DialogDescription>
            支持 CSV 和 JSON 数组。CSV 可带表头，也可直接粘贴账号数据行。
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() =>
              downloadFile(
                '账号导入模板.csv',
                '\uFEFF项目,名称,账号,密码,备注,网址,创建时间\n示例项目,管理后台,admin,请替换密码,示例备注,https://example.com,2026-01-01\n',
                'text/csv;charset=utf-8',
              )
            }
          >
            <Download />
            CSV 模板
          </Button>
          <Button variant="outline" onClick={() => file.current?.click()}>
            <Upload />
            选择 CSV / JSON
          </Button>
          <input
            ref={file}
            type="file"
            accept=".csv,.json"
            className="hidden"
            aria-label="选择账号导入文件"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              if (f.size > 1800000) {
                setError('文件过大，请分成小于 1.8 MiB 的文件')
                return
              }
              update({
                content: await f.text(),
                format: f.name.endsWith('.json') ? 'json' : 'csv',
              })
              e.target.value = ''
            }}
          />
        </div>
        <FieldGroup>
          <Field>
            <FieldLabel>导入项目</FieldLabel>
            <Select
              value={input.projectId || 'file'}
              onValueChange={(v) =>
                update({ projectId: v === 'file' ? '' : v })
              }
            >
              <SelectTrigger aria-label="导入目标项目">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="file">
                    使用文件中的项目名称（自动创建）
                  </SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="account-import-content">文件内容</FieldLabel>
            <Textarea
              id="account-import-content"
              className="min-h-36 font-mono"
              aria-describedby="account-import-help"
              value={input.content}
              onChange={(e) => update({ content: e.target.value })}
              placeholder="项目,名称,账号,密码,备注,网址,创建时间"
            />
            <FieldDescription id="account-import-help">
              无表头时须按项目、名称、账号、密码、备注、网址、创建时间排列，共 7
              列。 日期支持 2026-11-03 或 2026/11/03 11:13，未指定时区按 UTC。
            </FieldDescription>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={input.skipDuplicates}
              onCheckedChange={(v) => update({ skipDuplicates: v === true })}
            />
            跳过相同项目、名称和用户名的重复账号
          </label>
        </FieldGroup>
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="whitespace-pre-wrap">
              {error}
            </AlertDescription>
          </Alert>
        )}
        {preview && (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              可导入 {preview.imported} 条，跳过 {preview.skipped} 条，新建{' '}
              {preview.newProjects} 个项目。
            </p>
            <div className="max-h-40 overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>名称</TableHead>
                    <TableHead>账号</TableHead>
                    <TableHead>密码</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.accounts.slice(0, 50).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.label}</TableCell>
                      <TableCell>{a.username}</TableCell>
                      <TableCell>
                        {a.passwordConfigured ? '••••••••' : '未设置'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={pending || !input.content}
            onClick={() => void run(false)}
          >
            校验并预览
          </Button>
          <Button disabled={pending || !preview} onClick={() => void run(true)}>
            {pending && <LoaderCircle className="animate-spin" />}确认导入
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
