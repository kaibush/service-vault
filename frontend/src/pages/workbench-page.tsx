import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Bot,
  Folder,
  LoaderCircle,
  MessageSquare,
  Plus,
  Send,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  workspaceApi,
  type WorkSession,
  type WorkMessage,
} from '@/lib/workspace-api'
import { cn, formatDate } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { Markdown } from '@/components/markdown'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  Message,
  MessageContent,
  MessageHeader,
  MessageFooter,
} from '@/components/ui/message'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from '@/components/ui/message-scroller'

const statuses: Record<string, string> = {
  idle: '等待任务',
  running: '执行中',
  completed: '已完成',
  failed: '执行失败',
  cancelled: '已停止',
  interrupted: '已中断',
  cancelling: '正在停止',
}
export function WorkbenchPage() {
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const id = params.get('session') || ''
  const showConversation = !!id || params.get('draft') === '1'
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: workspaceApi.projects,
  })
  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: workspaceApi.providers,
  })
  const runner = useQuery({
    queryKey: ['runner'],
    queryFn: workspaceApi.runner,
    retry: false,
  })
  const sessions = useQuery({
    queryKey: ['work-sessions'],
    queryFn: workspaceApi.sessions,
    refetchInterval: (q) =>
      q.state.data?.sessions.some((s) => s.status === 'running') ? 2000 : false,
  })
  const projectId =
    params.get('project') || projects.data?.projects[0]?.id || ''
  const [providerId, setProviderId] = useState('local')
  const [model, setModel] = useState('')
  const [sandbox, setSandbox] = useState<'read-only' | 'workspace-write'>(
    'workspace-write',
  )
  const [deleting, setDeleting] = useState<WorkSession>()
  const [pendingDelete, setPendingDelete] = useState(false)
  const detail = useQuery({
    queryKey: ['work-session', id],
    queryFn: () => workspaceApi.session(id),
    enabled: !!id,
    refetchInterval: (q) =>
      q.state.data?.status === 'running' ||
      q.state.data?.status === 'cancelling'
        ? 1000
        : false,
  })
  const active = detail.data
  const project = projects.data?.projects.find(
    (p) => p.id === (active?.projectId || projectId),
  )
  const options = { projectId, providerId, model, sandbox }
  const select = (session: WorkSession) =>
    setParams({ project: session.projectId, session: session.id })
  return (
    <div className="flex h-full min-h-0 w-full">
      <aside
        className={cn(
          'flex w-full shrink-0 flex-col border-r bg-card md:w-64 lg:w-72',
          showConversation && 'hidden md:flex',
        )}
      >
        <div className="flex flex-col gap-3 border-b p-4">
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <Bot className="size-5 text-primary" />
            Codex 工作台
          </h1>
          <Select
            value={projectId || undefined}
            onValueChange={(v) => setParams({ project: v })}
          >
            <SelectTrigger aria-label="工作台项目">
              <SelectValue placeholder="选择项目" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {projects.data?.projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={() =>
              setParams(
                projectId ? { project: projectId, draft: '1' } : { draft: '1' },
              )
            }
          >
            <Plus />
            新建会话
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto p-2">
          {sessions.data?.sessions
            .filter((s) => s.projectId === projectId)
            .map((s) => (
              <div
                key={s.id}
                className={cn(
                  'flex items-center rounded-lg',
                  s.id === id && 'bg-accent',
                )}
              >
                <button
                  className="flex min-w-0 flex-1 flex-col gap-1 p-3 text-left"
                  onClick={() => select(s)}
                >
                  <span className="w-full truncate text-sm font-medium">
                    {s.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {statuses[s.status] || s.status} · {formatDate(s.updatedAt)}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`删除会话 ${s.title}`}
                  disabled={s.status === 'running'}
                  onClick={() => setDeleting(s)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          {sessions.isError && (
            <p className="p-3 text-sm text-destructive">
              {sessions.error.message}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 border-t p-4">
          <Badge variant={runner.data?.available ? 'success' : 'secondary'}>
            {runner.data?.available ? '本机 Codex 已连接' : '执行器未连接'}
          </Badge>
          <Button asChild variant="ghost" size="sm">
            <Link to="/projects">
              <Folder />
              管理项目目录
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to="/providers">管理模型供应商</Link>
          </Button>
        </div>
      </aside>
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col bg-card',
          !showConversation && 'hidden md:flex',
        )}
      >
        <header className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
          <Button
            className="md:hidden"
            variant="ghost"
            size="sm"
            onClick={() => setParams(projectId ? { project: projectId } : {})}
          >
            会话列表
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {active?.title || project?.name || '选择一个项目开始'}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {project?.directory || '尚未绑定本机目录'}
            </p>
          </div>
          {active && (
            <Badge
              variant={
                active.status === 'failed'
                  ? 'destructive'
                  : active.status === 'running'
                    ? 'info'
                    : 'secondary'
              }
            >
              {statuses[active.status]}
            </Badge>
          )}
        </header>
        {!id && (
          <div className="flex flex-col gap-4 border-b p-5">
            <p className="text-sm text-muted-foreground">
              描述需要完成的项目任务。Codex
              可以检查代码、执行命令、修改文件并反馈结果。
            </p>
            <div className="grid gap-3 lg:grid-cols-3">
              <Select
                value={providerId}
                onValueChange={(v) => {
                  setProviderId(v)
                  setModel(
                    providers.data?.providers.find((p) => p.id === v)?.model ||
                      '',
                  )
                }}
              >
                <SelectTrigger aria-label="任务供应商">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="local">本机 Codex 配置</SelectItem>
                    {providers.data?.providers.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Input
                aria-label="任务模型"
                placeholder="模型（留空使用默认）"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
              <Select
                value={sandbox}
                onValueChange={(v) => setSandbox(v as typeof sandbox)}
              >
                <SelectTrigger aria-label="任务权限">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="workspace-write">
                      允许修改项目文件
                    </SelectItem>
                    <SelectItem value="read-only">只读分析</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        {active && (
          <div className="flex flex-wrap gap-2 border-b px-5 py-2 text-xs text-muted-foreground">
            <span>
              {active.providerId === 'local'
                ? '本机 Codex'
                : providers.data?.providers.find(
                    (p) => p.id === active.providerId,
                  )?.name || '供应商已删除'}
            </span>
            <span>· {active.model || '默认模型'}</span>
            <span>
              ·{' '}
              {active.sandbox === 'workspace-write'
                ? '允许修改项目'
                : '只读分析'}
            </span>
          </div>
        )}
        {id && detail.isLoading ? (
          <Skeleton className="m-5 h-64" />
        ) : detail.isError ? (
          <Alert variant="destructive">
            <AlertTitle>无法打开会话</AlertTitle>
            <AlertDescription>
              {detail.error.message}
              <Button variant="outline" onClick={() => detail.refetch()}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Conversation
            key={id || `new-${projectId}`}
            session={active}
            options={options}
            canSend={!!project?.directory && !!runner.data?.available}
            disabledReason={
              !project?.directory
                ? '请先在项目管理中选择本机目录。'
                : runner.error?.message || '本机执行器尚未连接。'
            }
            onStarted={(session) => {
              client.setQueryData(['work-session', session.id], session)
              client.invalidateQueries({ queryKey: ['work-sessions'] })
              select(session)
            }}
          />
        )}
      </section>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(undefined)}
        title="删除任务会话？"
        description="会话记录将删除，项目中已完成的文件修改会保留。"
        confirmText="删除会话"
        destructive
        loading={pendingDelete}
        onConfirm={() => {
          if (!deleting) return
          setPendingDelete(true)
          workspaceApi
            .deleteSession(deleting.id)
            .then(() => {
              client.invalidateQueries({ queryKey: ['work-sessions'] })
              if (id === deleting.id) setParams({ project: projectId })
              setDeleting(undefined)
            })
            .catch((e) => toast.error(e.message))
            .finally(() => setPendingDelete(false))
        }}
      />
    </div>
  )
}
function Conversation({
  session,
  options,
  canSend,
  disabledReason,
  onStarted,
}: {
  session?: WorkSession
  options: Pick<WorkSession, 'projectId' | 'providerId' | 'model' | 'sandbox'>
  canSend: boolean
  disabledReason: string
  onStarted: (s: WorkSession) => void
}) {
  const client = useQueryClient()
  const [text, setText] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const running =
    session?.status === 'running' || session?.status === 'cancelling'
  const [stopping, setStopping] = useState(false)
  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() || running || pending) return
    const prompt = text
    setPending(true)
    setError('')
    try {
      const next = session ?? (await workspaceApi.createSession(options))
      const result = await workspaceApi.send(next.id, prompt)
      setText((v) => (v === prompt ? '' : v))
      onStarted(result)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="min-h-0 flex-1">
        <MessageScrollerProvider autoScroll>
          <MessageScroller>
            <MessageScrollerViewport>
              <MessageScrollerContent className="mx-auto max-w-4xl p-5 lg:p-7">
                {!session?.messages?.length && (
                  <MessageScrollerItem messageId="intro">
                    <div className="flex flex-col items-center gap-3 py-12 text-center">
                      <Bot className="size-10 text-primary" />
                      <p className="font-semibold">把任务交给 Codex</p>
                      <p className="max-w-md text-sm leading-6 text-muted-foreground">
                        例如：检查这个项目的启动流程，修复失败的测试，并说明改动。执行记录会随会话保存，离开页面后仍可回来查看。
                      </p>
                    </div>
                  </MessageScrollerItem>
                )}
                {session?.messages?.map((m) => (
                  <MessageScrollerItem
                    key={m.id}
                    messageId={m.id}
                    scrollAnchor={m.role === 'user'}
                  >
                    <WorkMessageView
                      message={m}
                      running={running && m.id === session.messages?.at(-1)?.id}
                    />
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>
      {(error || session?.error) && (
        <Alert variant="destructive" className="shrink-0 rounded-none">
          <AlertDescription>{error || session?.error}</AlertDescription>
        </Alert>
      )}
      <form
        onSubmit={send}
        className="flex shrink-0 flex-col gap-3 border-t p-4 lg:px-7"
      >
        {!canSend && (
          <p className="text-xs text-destructive">{disabledReason}</p>
        )}
        <Textarea
          aria-label="项目任务消息"
          placeholder="描述项目任务… Enter 换行，Ctrl / ⌘ Enter 发送"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={65536}
          className="max-h-40 min-h-24"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {running
              ? '任务在本机执行中，可查看命令和文件变更。'
              : '任务只使用你选择的项目与供应商。'}
          </span>
          {running ? (
            <Button
              type="button"
              variant="outline"
              disabled={stopping}
              onClick={() => {
                if (!session) return
                setStopping(true)
                workspaceApi
                  .cancel(session.id)
                  .then(() =>
                    client.invalidateQueries({
                      queryKey: ['work-session', session.id],
                    }),
                  )
                  .catch((e) => toast.error(e.message))
                  .finally(() => setStopping(false))
              }}
            >
              <Square />
              停止任务
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={!canSend || pending || !text.trim()}
            >
              {pending ? <LoaderCircle className="animate-spin" /> : <Send />}
              发送任务
            </Button>
          )}
        </div>
      </form>
    </>
  )
}
function WorkMessageView({
  message,
  running,
}: {
  message: WorkMessage
  running: boolean
}) {
  return (
    <Message align={message.role === 'user' ? 'end' : 'start'}>
      <MessageContent>
        <MessageHeader>
          {message.role === 'user' ? '你' : 'Codex'}
        </MessageHeader>
        {message.text && (
          <Bubble
            align={message.role === 'user' ? 'end' : 'start'}
            variant={message.role === 'user' ? 'secondary' : 'ghost'}
          >
            <BubbleContent>
              {message.role === 'user' ? (
                <p className="whitespace-pre-wrap">{message.text}</p>
              ) : (
                <Markdown value={message.text} />
              )}
            </BubbleContent>
          </Bubble>
        )}
        {message.events?.map((event) => (
          <details
            className="overflow-hidden rounded-lg border bg-background"
            key={event.id}
          >
            <summary className="flex cursor-pointer items-center gap-2 p-3 text-xs">
              <Terminal className="size-3.5" />
              <span className="min-w-0 flex-1 truncate">
                {event.type === 'file_change'
                  ? '文件变更'
                  : event.type === 'command_execution'
                    ? event.text.split('\n')[0]
                    : '工具调用'}
              </span>
              <Badge variant="outline">
                {event.status === 'in_progress'
                  ? '执行中'
                  : event.status === 'failed'
                    ? '失败'
                    : '完成'}
              </Badge>
            </summary>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all border-t p-3 text-xs">
              {event.text}
            </pre>
          </details>
        ))}
        {running && (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <LoaderCircle className="size-4 animate-spin" />
            Codex 正在处理任务…
          </p>
        )}
        <MessageFooter>{formatDate(message.createdAt)}</MessageFooter>
      </MessageContent>
    </Message>
  )
}
