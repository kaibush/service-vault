import { useState } from 'react'
import { useCurrentUser } from '@/context/current-user'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Folder, Plus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { workspaceApi, type Project } from '@/lib/workspace-api'
import { ProjectEditor } from '@/components/project-editor'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/empty-state'
import { ConfirmDialog } from '@/components/confirm-dialog'
export function ProjectsPage() {
  const isAdmin = useCurrentUser().role === 'admin'
  const client = useQueryClient()
  const list = useQuery({
    queryKey: ['projects'],
    queryFn: workspaceApi.projects,
  })
  const [editing, setEditing] = useState<Project | null | undefined>()
  const [remove, setRemove] = useState<Project>()
  const [pending, setPending] = useState(false)
  return (
    <div className="page-shell flex flex-col gap-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">项目管理</h1>
          <p className="page-description">
            为账号和 Codex 会话建立项目，绑定本机工作目录。
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus />
          新建项目
        </Button>
      </div>
      {list.isLoading ? (
        <Skeleton className="h-64" />
      ) : list.isError ? (
        <EmptyState
          title="加载失败"
          description={list.error.message}
          action={<Button onClick={() => list.refetch()}>重试</Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {list.data?.projects.map((p) => (
            <Card key={p.id}>
              <CardHeader>
                <Folder className="size-6 text-primary" />
                <CardTitle>{p.name}</CardTitle>
                <CardDescription className="break-all">
                  {p.directory || '尚未绑定本机目录'}
                </CardDescription>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {p.notes}
                </p>
              </CardHeader>
              <CardFooter className="flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/accounts?project=${p.id}`}>查看账号</Link>
                </Button>
                {isAdmin && (
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/workbench?project=${p.id}`}>打开工作台</Link>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`编辑项目 ${p.name}`}
                  onClick={() => setEditing(p)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`删除项目 ${p.name}`}
                  onClick={() => setRemove(p)}
                >
                  <Trash2 />
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
      {list.data?.projects.length === 0 && (
        <EmptyState
          title="从一个项目开始"
          description="添加项目后即可分别管理账号和代码任务。"
        />
      )}
      {editing !== undefined && (
        <ProjectEditor
          project={editing ?? undefined}
          onClose={() => setEditing(undefined)}
        />
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(v) => !v && setRemove(undefined)}
        title="删除项目？"
        description="有账号或任务会话的项目需要先清理关联记录，删除项目会一并删除其空表格和列配置。"
        confirmText="删除项目"
        destructive
        loading={pending}
        onConfirm={() => {
          if (!remove) return
          setPending(true)
          workspaceApi
            .deleteProject(remove.id)
            .then(() => {
              client.invalidateQueries({ queryKey: ['projects'] })
              client.invalidateQueries({ queryKey: ['account-tables'] })
              setRemove(undefined)
            })
            .catch((e) => toast.error(e.message))
            .finally(() => setPending(false))
        }}
      />
    </div>
  )
}
