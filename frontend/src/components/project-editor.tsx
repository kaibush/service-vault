import { useCurrentUser } from '@/context/current-user'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Folder, LoaderCircle, Save } from 'lucide-react'
import { workspaceApi, type Project } from '@/lib/workspace-api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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

export function ProjectEditor({
  project,
  onClose,
  onSaved,
}: {
  project?: Project
  onClose: () => void
  onSaved?: (project: Project) => void
}) {
  const isAdmin = useCurrentUser().role === 'admin'
  const client = useQueryClient()
  const [name, setName] = useState(project?.name ?? '')
  const [directory, setDirectory] = useState(project?.directory ?? '')
  const [notes, setNotes] = useState(project?.notes ?? '')
  const [browse, setBrowse] = useState(false)
  const [path, setPath] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const dirs = useQuery({
    queryKey: ['host-directories', path],
    queryFn: () => workspaceApi.directories(path),
    enabled: browse,
    retry: false,
  })
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      const saved = await workspaceApi.saveProject(project?.id, {
        name,
        directory,
        notes,
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: ['projects'] }),
        client.invalidateQueries({ queryKey: ['account-tables'] }),
      ])
      onSaved?.(saved)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !pending) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{project ? '编辑项目' : '新建项目'}</DialogTitle>
          <DialogDescription>
            同一项目集中管理账号和 Codex 任务。账号项目可暂不绑定目录。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-5">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="project-name">项目名称</FieldLabel>
              <Input
                id="project-name"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="project-directory">本机项目目录</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="project-directory"
                  disabled={!isAdmin}
                  value={directory}
                  onChange={(e) => setDirectory(e.target.value)}
                  placeholder="/root/project/my-project"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isAdmin}
                  onClick={() => setBrowse((v) => !v)}
                >
                  <Folder />
                  浏览
                </Button>
              </div>
              <FieldDescription>
                管理员可绑定本机目录，让 Codex 在项目中执行任务。
              </FieldDescription>
            </Field>
            {browse && (
              <div className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-all text-xs">
                    {path || '选择项目根目录'}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPath('')}
                  >
                    根目录
                  </Button>
                </div>
                {dirs.isError ? (
                  <p className="text-sm text-destructive">
                    {dirs.error.message}
                  </p>
                ) : (
                  <div className="flex max-h-48 flex-col overflow-auto">
                    {(path ? dirs.data?.directories : dirs.data?.roots)?.map(
                      (d) => (
                        <Button
                          key={d}
                          type="button"
                          variant="ghost"
                          className="justify-start"
                          onClick={() => setPath(d)}
                        >
                          <Folder />
                          <span className="truncate">{d}</span>
                        </Button>
                      ),
                    )}
                    {dirs.isFetching && (
                      <LoaderCircle className="animate-spin" />
                    )}
                  </div>
                )}
                {path && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setDirectory(path)
                      setBrowse(false)
                    }}
                  >
                    使用此目录
                  </Button>
                )}
              </div>
            )}
            <Field>
              <FieldLabel htmlFor="project-notes">项目备注</FieldLabel>
              <Textarea
                id="project-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={65536}
              />
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? <LoaderCircle className="animate-spin" /> : <Save />}
            保存项目
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
