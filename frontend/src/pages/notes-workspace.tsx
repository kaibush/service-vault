import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Columns2, Eye, FileText, LoaderCircle, PencilLine, Plus, Save, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn, formatCreatedDate, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { MarkdownEditor, type EditorMode } from '@/components/markdown'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import type { PostDetail } from '@/types'

type Draft = { title: string; tags: string; content: string }

const emptyDraft: Draft = { title: '', tags: '', content: '' }

function toDraft(post: Pick<PostDetail, 'title' | 'tags' | 'content'>): Draft {
  return { title: post.title, tags: post.tags, content: post.content }
}

export function NotesWorkspace({ selectedId }: { selectedId?: string }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const creating = selectedId === 'new'
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [saved, setSaved] = useState<Draft>(emptyDraft)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [autosaving, setAutosaving] = useState(false)
  const [viewMode, setViewMode] = useState<EditorMode>(creating ? 'edit' : 'preview')
  const lastLoaded = useRef('')
  const viewNoteRef = useRef(selectedId ?? '')
  const debouncedSearch = useDebouncedValue(search, 250)

  const list = useQuery({ queryKey: ['posts', debouncedSearch], queryFn: () => api.posts(debouncedSearch) })
  const detail = useQuery({
    queryKey: ['post', selectedId],
    queryFn: () => api.post(selectedId!),
    enabled: Boolean(selectedId) && !creating,
  })

  const posts = list.data?.posts ?? []
  const tags = useMemo(() => {
    const all = new Set<string>()
    for (const post of posts) splitTags(post.tags).forEach((tag) => all.add(tag))
    return [...all].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  }, [posts])
  const visiblePosts = useMemo(
    () => (tagFilter ? posts.filter((post) => splitTags(post.tags).includes(tagFilter)) : posts),
    [posts, tagFilter],
  )
  const dirty = draft.title !== saved.title || draft.tags !== saved.tags || draft.content !== saved.content
  const canSave = draft.title.trim().length > 0

  useEffect(() => {
    const key = selectedId ?? ''
    if (viewNoteRef.current === key) return
    const previous = viewNoteRef.current
    viewNoteRef.current = key
    if (previous === 'new' && key && key !== 'new') return
    setViewMode(creating ? 'edit' : 'preview')
  }, [creating, selectedId])

  useEffect(() => {
    if (creating) {
      if (lastLoaded.current !== 'new') {
        setDraft(emptyDraft)
        setSaved(emptyDraft)
        lastLoaded.current = 'new'
      }
      return
    }
    if (!selectedId) {
      lastLoaded.current = ''
      return
    }
    if (detail.data && lastLoaded.current !== String(detail.data.id)) {
      const next = toDraft(detail.data)
      setDraft(next)
      setSaved(next)
      lastLoaded.current = String(detail.data.id)
    }
  }, [creating, detail.data, selectedId])

  const persist = useCallback(async (value: Draft) => {
    const payload = { title: value.title.trim(), tags: value.tags.trim(), content: value.content }
    if (creating || !selectedId) return api.createPost(payload)
    return api.updatePost(selectedId, payload)
  }, [creating, selectedId])

  const applySaved = useCallback((result: PostDetail, created: boolean) => {
    const next = toDraft(result)
    lastLoaded.current = String(result.id)
    setSaved(next)
    setDraft((current) => (
      current.title.trim() === result.title && current.tags.trim() === result.tags && current.content === result.content
        ? next
        : current
    ))
    client.invalidateQueries({ queryKey: ['posts'] })
    client.setQueryData(['post', String(result.id)], result)
    if (created) {
      toast.success('笔记已创建')
      navigate(`/posts/${result.id}`, { replace: true })
    }
  }, [client, navigate])

  const save = useMutation({
    mutationFn: () => persist(draft),
    onSuccess: (result) => applySaved(result, creating || selectedId !== String(result.id)),
    onError: (error) => toast.error(error.message),
  })

  const autosave = useDebouncedValue(dirty && !creating && canSave ? draft : null, 1400)
  useEffect(() => {
    if (!autosave || save.isPending) return
    let cancelled = false
    setAutosaving(true)
    void persist(autosave)
      .then((result) => {
        if (!cancelled) applySaved(result, false)
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : '自动保存失败')
      })
      .finally(() => {
        if (!cancelled) setAutosaving(false)
      })
    return () => { cancelled = true }
  }, [applySaved, autosave, persist, save.isPending])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (canSave && dirty && !save.isPending) save.mutate()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canSave, dirty, save])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const remove = useMutation({
    mutationFn: () => api.deletePost(selectedId!),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['posts'] })
      toast.success('笔记已删除')
      setDeleteOpen(false)
      navigate('/posts')
    },
    onError: (error) => toast.error(error.message),
  })

  const statusText = save.isPending || autosaving ? '保存中…' : dirty ? '未保存' : selectedId ? '已保存' : '草稿'

  return (
    <div className="flex h-full min-h-0 flex-1 bg-background">
      <aside className={cn('w-full flex-col border-r bg-sidebar md:w-72 md:max-w-72 lg:w-80 lg:max-w-80', selectedId ? 'hidden md:flex' : 'flex')}>
        <div className="border-b px-3 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight">笔记</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">{visiblePosts.length} 篇{tagFilter ? ` · ${tagFilter}` : ''}</p>
            </div>
            <Button size="sm" className="gap-1.5" onClick={() => navigate('/posts/new')}>
              <Plus className="size-3.5" />新建
            </Button>
          </div>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索标题、正文或标签" />
          </div>
          {tags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1">
              <button
                type="button"
                className={cn('rounded-md border px-2 py-0.5 text-xs font-medium transition-colors', tagFilter === '' ? 'border-primary/30 bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:text-foreground')}
                onClick={() => setTagFilter('')}
              >
                全部
              </button>
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={cn('rounded-md border px-2 py-0.5 text-xs font-medium transition-colors', tagFilter === tag ? 'border-primary/30 bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:text-foreground')}
                  onClick={() => setTagFilter(tagFilter === tag ? '' : tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2">
            {list.isLoading ? (
              <div className="space-y-1.5 p-1.5">
                {[1, 2, 3, 4, 5].map((item) => (
                  <div key={item} className="h-16 animate-pulse rounded-lg bg-muted/70" />
                ))}
              </div>
            ) : visiblePosts.length === 0 && !creating ? (
              <div className="px-4 py-12 text-center">
                <div className="mx-auto mb-3 grid size-10 place-items-center rounded-lg border bg-background text-muted-foreground">
                  <FileText className="size-4" />
                </div>
                <p className="text-sm font-medium">{search || tagFilter ? '没有匹配的笔记' : '还没有笔记'}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{search || tagFilter ? '换个关键词，或清空标签筛选。' : '点击新建开始写第一篇 Markdown。'}</p>
              </div>
            ) : (
              <div className="vault-stagger space-y-0.5">
                {creating && <NoteListItem active title="未命名笔记" createdAt={Math.floor(Date.now() / 1000)} />}
                {visiblePosts.map((post, index) => (
                  <NoteListItem
                    key={post.id}
                    index={index}
                    active={!creating && selectedId === String(post.id)}
                    title={post.title}
                    createdAt={post.createdAt}
                    href={`/posts/${post.id}`}
                  />
                ))}
              </div>
            )}
          </div>
        </ScrollArea>
      </aside>

      <section className={cn('min-w-0 flex-1 flex-col bg-background', selectedId ? 'flex' : 'hidden md:flex')}>
        {selectedId && (
          <div className="flex items-center gap-2 border-b px-3 py-2 md:hidden">
            <Button asChild variant="ghost" size="sm"><Link to="/posts">列表</Link></Button>
            <span className="truncate text-sm font-medium">{draft.title || '未命名笔记'}</span>
            <span className="ml-auto text-xs text-muted-foreground">{statusText}</span>
          </div>
        )}
        {!selectedId ? (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div>
              <div className="mx-auto mb-3 grid size-12 place-items-center rounded-lg border bg-muted">
                <FileText className="size-6 text-muted-foreground" />
              </div>
              <h2 className="text-sm font-semibold tracking-tight">选择一篇笔记</h2>
              <p className="mt-1 text-sm text-muted-foreground">从左侧打开，或新建一篇 Markdown 笔记。</p>
              <Button className="mt-4 gap-1.5" onClick={() => navigate('/posts/new')}>
                <Plus className="size-3.5" />新建笔记
              </Button>
            </div>
          </div>
        ) : detail.isLoading && !creating ? (
          <div className="grid flex-1 place-items-center text-sm text-muted-foreground">正在打开笔记…</div>
        ) : detail.isError && !creating ? (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <p className="text-sm text-destructive">无法读取这篇笔记。</p>
            <Button asChild variant="outline" className="mt-4"><Link to="/posts">返回列表</Link></Button>
          </div>
        ) : (
          <NoteEditor
            draft={draft}
            setDraft={setDraft}
            statusText={statusText}
            dirty={dirty}
            canSave={canSave}
            saving={save.isPending}
            creating={creating}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onSave={() => save.mutate()}
            onDelete={() => setDeleteOpen(true)}
          />
        )}
      </section>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="删除这条笔记？"
        description="删除后无法恢复。"
        confirmText="删除笔记"
        destructive
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  )
}

const viewModes: { id: EditorMode; label: string; hint: string; icon: typeof Eye }[] = [
  { id: 'preview', label: '预览', hint: '只读渲染', icon: Eye },
  { id: 'edit', label: '编辑', hint: '只显示编辑器', icon: PencilLine },
  { id: 'split', label: '分栏', hint: '编辑和预览同时存在', icon: Columns2 },
]

function NoteEditor({
  draft,
  setDraft,
  statusText,
  dirty,
  canSave,
  saving,
  creating,
  viewMode,
  onViewModeChange,
  onSave,
  onDelete,
}: {
  draft: Draft
  setDraft: (updater: (current: Draft) => Draft) => void
  statusText: string
  dirty: boolean
  canSave: boolean
  saving: boolean
  creating: boolean
  viewMode: EditorMode
  onViewModeChange: (mode: EditorMode) => void
  onSave: () => void
  onDelete: () => void
}) {
  const reading = viewMode === 'preview'
  const tagItems = splitTags(draft.tags)

  return (
    <>
      <div className="flex flex-col gap-2 border-b px-4 py-3 lg:flex-row lg:items-center">
        {reading ? (
          <h2 className="min-w-0 truncate text-lg font-semibold tracking-tight">{draft.title || '无标题笔记'}</h2>
        ) : (
          <Input
            className="h-9 border-0 bg-transparent px-0 text-lg font-semibold shadow-none focus-visible:ring-0"
            value={draft.title}
            onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
            placeholder="无标题笔记"
          />
        )}
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <div className="inline-flex rounded-lg border bg-muted/70 p-0.5">
            {viewModes.map((mode) => {
              const Icon = mode.icon
              const active = viewMode === mode.id
              return (
                <button
                  key={mode.id}
                  type="button"
                  title={mode.hint}
                  onClick={() => onViewModeChange(mode.id)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors',
                    active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-3.5" />
                  {mode.label}
                </button>
              )
            })}
          </div>
          <span className={cn('hidden text-xs sm:inline', dirty ? 'text-primary' : 'text-muted-foreground')}>{statusText}</span>
          <Button size="sm" className="gap-1.5" disabled={!canSave || saving || !dirty} onClick={onSave}>
            {saving ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            保存
          </Button>
          {!creating && (
            <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={onDelete}>
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      {reading ? (
        tagItems.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 border-b px-4 py-2">
            {tagItems.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}
          </div>
        ) : null
      ) : (
        <div className="border-b px-4 py-2">
          <Input
            className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            value={draft.tags}
            onChange={(event) => setDraft((current) => ({ ...current, tags: event.target.value }))}
            placeholder="标签，使用中英文逗号分隔"
          />
        </div>
      )}
      <div className="min-h-0 flex-1">
        {reading && !draft.content.trim() ? (
          <div className="grid h-full place-items-center p-8 text-center">
            <div>
              <FileText className="mx-auto mb-3 size-8 text-muted-foreground" />
              <p className="text-sm font-medium">还没有正文</p>
              <p className="mt-1 text-sm text-muted-foreground">切换到编辑开始写，或使用分栏边写边看。</p>
              <div className="mt-4 flex justify-center gap-2">
                <Button size="sm" className="gap-1.5" onClick={() => onViewModeChange('edit')}>
                  <PencilLine className="size-3.5" />开始编辑
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onViewModeChange('split')}>
                  <Columns2 className="size-3.5" />分栏编辑
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <MarkdownEditor
            value={draft.content}
            onChange={(content) => setDraft((current) => ({ ...current, content }))}
            onSave={() => { if (canSave && dirty) onSave() }}
            height="100%"
            mode={viewMode}
            showPreviewControls={false}
            placeholder={creating ? '开始写第一篇笔记…' : '支持 Markdown，可写标题、列表、表格、代码块和待办……'}
          />
        )}
      </div>
    </>
  )
}

function NoteListItem({
  title,
  createdAt,
  href,
  active,
  index = 0,
}: {
  title: string
  createdAt: number
  href?: string
  active?: boolean
  index?: number
}) {
  const className = cn(
    'vault-note-item vault-enter block rounded-lg px-3 py-2.5 transition-colors duration-150',
    active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'hover:bg-muted/70',
  )
  const inner = (
    <div className={className} style={{ animationDelay: `${Math.min(index, 12) * 22}ms` }}>
      <div className="truncate text-[15px] font-medium leading-6">{title || '未命名笔记'}</div>
      <div className="mt-1 text-xs leading-4 text-muted-foreground">{formatCreatedDate(createdAt)}</div>
    </div>
  )
  if (!href) return inner
  return <Link to={href} className="block">{inner}</Link>
}
