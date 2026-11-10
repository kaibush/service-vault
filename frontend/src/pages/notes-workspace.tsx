import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowUpDown, BookOpen, ChevronDown, FileText, FolderOpen, LayoutTemplate, NotebookPen, Plus, Search, Tags, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn, formatRelativeTime, splitTags } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { NoteDocument } from '@/pages/note-document'
import { useCurrentUser } from '@/context/current-user'
import { emptyNoteDraft, listNewDrafts, migrateNewDraft, noteDraftEvent, readNewDraft, removeNewDraft, saveNewDraft, type SavedNoteDraft } from '@/lib/note-drafts'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'

const templates = [
  { id: 'blank', icon: FileText, title: '空白笔记', description: '从一个想法开始', content: '' },
  { id: 'deployment', icon: FolderOpen, title: '部署记录', description: '整理环境、命令与排查过程', content: '# 部署记录\n\n## 服务信息\n\n| 项目 | 内容 |\n| --- | --- |\n| 服务名称 |  |\n| 访问地址 |  |\n| 部署环境 |  |\n\n## 部署步骤\n\n```bash\n# 在这里记录部署命令\n```\n\n## 检查清单\n\n- [ ] 环境准备\n- [ ] 配置完成\n- [ ] 运行验证\n\n## 问题与解决方案\n\n' },
  { id: 'meeting', icon: NotebookPen, title: '会议纪要', description: '记录讨论、结论与下一步', content: '# 会议纪要\n\n> 日期：\n> 参与人：\n\n## 讨论主题\n\n1. \n\n## 关键结论\n\n- \n\n## 行动事项\n\n| 任务 | 负责人 | 截止日期 |\n| --- | --- | --- |\n|  |  |  |\n\n- [ ] 待办事项\n' },
  { id: 'knowledge', icon: BookOpen, title: '知识卡片', description: '让学习成为可复用的知识', content: '# 知识卡片\n\n## 核心概念\n\n用自己的语言解释这个概念。\n\n## 示例\n\n```javascript\n// 添加示例代码\n```\n\n## 要点\n\n- \n\n## 参考链接\n\n- [资料标题](https://example.com)\n' },
]

export function NotesWorkspace({ selectedId: selectedProp }: { selectedId?: string } = {}) {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const location = useLocation()
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const selectedId = selectedProp ?? location.pathname.split('/')[2]
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('updated')
  const [templateOpen, setTemplateOpen] = useState(false)
  const [drafts, setDrafts] = useState(() => listNewDrafts(user.id))
  const [removeDraft, setRemoveDraft] = useState<SavedNoteDraft>()
  const templateRequest = useRef('')
  const draftId = params.get('draft') || ''
  useEffect(() => {
    migrateNewDraft(user.id)
    const refresh = () => setDrafts(listNewDrafts(user.id))
    refresh()
    window.addEventListener(noteDraftEvent, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(noteDraftEvent, refresh); window.removeEventListener('storage', refresh) }
  }, [user.id])
  const importInput = useRef<HTMLInputElement>(null)
  const debouncedSearch = useDebouncedValue(search, 200)
  const list = useQuery({ queryKey: debouncedSearch ? ['posts', 'search', debouncedSearch] : ['posts', 'all'], queryFn: () => api.posts(debouncedSearch) })
  const allNotes = useQuery({ queryKey: ['posts', 'all'], queryFn: () => api.posts() })
  const tag = params.get('tag') || ''
  const notes = useMemo(() => (list.data?.posts ?? []).filter((p) => !tag || splitTags(p.tags).includes(tag)).sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'zh-CN') : b.updatedAt - a.updatedAt || b.id - a.id), [list.data, tag, sort])
  const tags = useMemo(() => [...new Set((allNotes.data?.posts ?? []).flatMap((p) => splitTags(p.tags)))], [allNotes.data])
  function openTemplate(id: string, replace = false) {
    setTemplateOpen(false)
    const template = templates.find(t => t.id === id)
    const initialDraft = template && id !== 'blank' ? { title: template.title, content: template.content, tags: '' } : emptyNoteDraft
    const draftId = crypto.randomUUID()
    try { saveNewDraft(user.id, draftId, initialDraft) }
    catch { toast.error('浏览器无法保存草稿，编辑后请创建笔记或导出 Markdown。') }
    navigate(`/posts/new?draft=${draftId}`, { replace, state: { initialDraft } })
  }
  useEffect(() => {
    const template = params.get('template')
    if (selectedId !== 'new' || !template || draftId) { templateRequest.current = ''; return }
    if (templateRequest.current === location.key) return
    templateRequest.current = location.key
    openTemplate(template, true)
  }, [selectedId, params, draftId, location.key])
  async function importMarkdown(file?: File) {
    if (!file) return
    try {
      const content = await file.text()
      const firstTitle = content.match(/^#\s+(.+)$/m)?.[1]
      const result = await api.createPost({ title: (firstTitle || file.name.replace(/\.(md|markdown|txt)$/i, '') || '导入的笔记').slice(0, 200), tags: '导入', content })
      client.invalidateQueries({ queryKey: ['posts'] }); navigate(`/posts/${result.id}`); toast.success('Markdown 笔记已导入')
    } catch (error) { toast.error(error instanceof Error ? error.message : '导入失败') }
  }
  const initialDraft = draftId ? readNewDraft(user.id, draftId) ?? location.state?.initialDraft : undefined
  return <div className="flex h-full min-h-0 w-full">
    <aside className={cn('notes-list', selectedId && 'hidden md:flex')}>
      <div className="flex flex-col gap-4 border-b p-5"><div className="flex items-center justify-between"><div><h1 className="text-lg font-bold tracking-tight">笔记空间</h1><p className="mt-1 text-xs text-muted-foreground">{allNotes.data?.posts.length ?? 0} 篇笔记，持续积累</p></div><DropdownMenu><DropdownMenuTrigger asChild><Button size="sm"><Plus />新建<ChevronDown /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup><DropdownMenuItem onSelect={() => navigate('/posts/new')}><NotebookPen />草稿与模板</DropdownMenuItem><DropdownMenuItem onSelect={() => openTemplate('blank')}><FileText />空白笔记</DropdownMenuItem><DropdownMenuItem onSelect={() => setTemplateOpen(true)}><LayoutTemplate />从模板创建</DropdownMenuItem><DropdownMenuItem onSelect={() => importInput.current?.click()}><Upload />导入 Markdown</DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent></DropdownMenu></div><InputGroup><InputGroupInput placeholder="搜索标题、正文或标签…" aria-label="搜索笔记" value={search} onChange={(e) => setSearch(e.target.value)} /><InputGroupAddon><Search /></InputGroupAddon>{search && <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="清空笔记搜索" onClick={() => setSearch('')}><X /></InputGroupButton></InputGroupAddon>}</InputGroup><div className="flex items-center justify-between gap-2"><Select value={tag || '__all'} onValueChange={(v) => setParams((next) => { v === '__all' ? next.delete('tag') : next.set('tag', v); return next })}><SelectTrigger className="w-36" aria-label="筛选笔记标签"><Tags className="size-3.5" /><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem value="__all">全部标签</SelectItem>{tags.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectGroup></SelectContent></Select><Button variant="ghost" size="sm" onClick={() => setSort((v) => v === 'title' ? 'updated' : 'title')}><ArrowUpDown />{sort === 'title' ? '名称' : '最近'}</Button></div></div>
      <div className="flex-1 overflow-y-auto p-2.5"><div className="px-3 py-2 text-[11px] font-medium text-muted-foreground">{tag ? `${tag} · ` : ''}全部笔记 · {notes.length}</div>{list.isLoading ? <div className="flex flex-col gap-3 p-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div> : list.isError ? <div className="p-4 text-sm text-destructive">{list.error.message}<Button variant="outline" size="sm" className="mt-3" onClick={() => list.refetch()}>重试</Button></div> : <div className="flex flex-col gap-1">{selectedId === 'new' && <div className="note-list-item active"><span className="flex items-center gap-2 text-sm font-semibold"><FileText className="size-4 text-primary" />新的笔记<Badge variant="outline" className="ml-auto">草稿</Badge></span><span className="text-xs text-muted-foreground">等待保存你的想法…</span></div>}{notes.map((post) => <button key={post.id} onClick={() => navigate(`/posts/${post.id}${tag ? `?tag=${encodeURIComponent(tag)}` : ''}`)} className={cn('note-list-item', selectedId === String(post.id) && 'active')}><span className="flex items-start gap-2"><FileText className={cn('mt-0.5 size-4 shrink-0', selectedId === String(post.id) ? 'text-primary' : 'text-muted-foreground')} /><span className="line-clamp-2 text-sm font-semibold leading-5">{post.title}</span></span><span className="line-clamp-2 text-xs leading-5 text-muted-foreground">{post.excerpt.replace(/[#*`>\[\]]/g, '') || '还没有正文'}</span><span className="flex flex-wrap items-center gap-1.5">{splitTags(post.tags).slice(0, 2).map((t) => <Badge variant="secondary" key={t}>{t}</Badge>)}<span className="ml-auto text-[11px] text-muted-foreground">{formatRelativeTime(post.updatedAt)}</span></span></button>)}{!notes.length && <div className="flex flex-col items-center gap-2 px-3 py-10 text-center"><Search className="mb-2 size-7 text-muted-foreground" /><p className="text-sm font-medium">{search || tag ? '没有找到相关笔记' : '还没有笔记'}</p><p className="text-xs leading-5 text-muted-foreground">{search || tag ? '换一个关键词，或选择全部标签。' : '从空白笔记或模板开始记录。'}</p></div>}</div>}</div><div className="flex items-center gap-2 border-t px-5 py-3 text-xs text-muted-foreground"><NotebookPen className="size-3.5" />Markdown · 自动保存 · R2 附件</div>
    </aside>
    {selectedId === 'new' && (!draftId || !initialDraft) ? <NewNoteStart drafts={drafts} missingDraft={!!draftId && !initialDraft} onTemplate={openTemplate} onRestore={id => navigate(`/posts/new?draft=${id}`)} onRemove={setRemoveDraft} /> : selectedId ? <NoteDocument key={selectedId === 'new' ? `new-${draftId}` : selectedId} id={selectedId} draftId={draftId} startEditing={location.pathname.endsWith('/edit')} initialDraft={initialDraft} /> : <section className="hidden min-w-0 flex-1 overflow-y-auto md:block"><div className="mx-auto flex max-w-3xl flex-col gap-7 px-8 py-14 lg:px-12"><div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><NotebookPen className="size-7" /></div><div><p className="page-kicker">YOUR KNOWLEDGE SPACE</p><h2 className="text-3xl font-bold tracking-tight">每一个想法，都值得记下来。</h2><p className="mt-3 max-w-lg text-sm leading-7 text-muted-foreground">部署经验、会议纪要、随手灵感。在这里，用 Markdown 记录，用标签整理，用图片与附件让内容更完整。</p></div><div className="flex gap-3"><Button onClick={() => navigate('/posts/new')}><Plus />新建笔记</Button><Button variant="outline" onClick={() => importInput.current?.click()}><Upload />导入 Markdown</Button></div><div className="mt-2"><h3 className="mb-4 text-sm font-semibold">从一个模板开始</h3><div className="grid gap-3 lg:grid-cols-3">{templates.slice(1).map(({ id, icon: Icon, title, description }) => <button key={id} onClick={() => openTemplate(id)} className="flex flex-col gap-3 rounded-xl border bg-card p-5 text-left transition-colors hover:border-primary/40"><Icon className="size-5 text-primary" /><span className="text-sm font-semibold">{title}</span><span className="text-xs leading-5 text-muted-foreground">{description}</span></button>)}</div></div>{notes.length > 0 && <div><h3 className="mb-3 text-sm font-semibold">最近更新</h3><div className="flex flex-col gap-2">{notes.slice(0, 3).map((p) => <button key={p.id} onClick={() => navigate(`/posts/${p.id}`)} className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3 text-left"><FileText className="size-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate text-sm">{p.title}</span><span className="shrink-0 text-xs text-muted-foreground">{formatRelativeTime(p.updatedAt)}</span></button>)}</div></div>}</div></section>}
    <ConfirmDialog open={!!removeDraft} onOpenChange={open => !open && setRemoveDraft(undefined)} title="删除这份浏览器草稿？" description="草稿尚未同步到资料库，删除后无法恢复。" confirmText="删除草稿" destructive onConfirm={() => { if (!removeDraft) return; try { removeNewDraft(user.id, removeDraft.id); setRemoveDraft(undefined) } catch { toast.error('无法删除草稿，请重试') } }} />
    <input ref={importInput} type="file" className="hidden" accept=".md,.markdown,.txt" aria-label="导入 Markdown 文件" onChange={(e) => { void importMarkdown(e.target.files?.[0]); e.target.value = '' }} />
    <Dialog open={templateOpen} onOpenChange={setTemplateOpen}><DialogContent><DialogHeader><DialogTitle>选择笔记模板</DialogTitle><DialogDescription>用一个清晰的结构，开始新的记录。</DialogDescription></DialogHeader><div className="grid grid-cols-2 gap-3">{templates.map(({ id, icon: Icon, title, description }) => <button key={id} onClick={() => openTemplate(id)} className="flex flex-col gap-2 rounded-xl border p-4 text-left hover:border-primary/40"><Icon className="size-5 text-primary" /><span className="text-sm font-semibold">{title}</span><span className="text-xs text-muted-foreground">{description}</span></button>)}</div></DialogContent></Dialog>
  </div>
}

function NewNoteStart({ drafts, missingDraft, onTemplate, onRestore, onRemove }: { drafts: SavedNoteDraft[]; missingDraft: boolean; onTemplate: (id: string) => void; onRestore: (id: string) => void; onRemove: (draft: SavedNoteDraft) => void }) {
  return <section className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-card"><div className="mx-auto flex max-w-4xl flex-col gap-7 px-5 py-8 lg:px-10 lg:py-12"><div><h2 className="text-2xl font-bold">新建笔记</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">继续已有草稿，或者从模板、空白笔记开始。每份新笔记单独保存，不会覆盖其他草稿。</p></div>
    {missingDraft && <Alert><AlertDescription>未找到这份草稿。草稿保存在创建它的浏览器中，可以选择其他草稿或新建笔记。</AlertDescription></Alert>}
    <div><h3 className="mb-3 text-sm font-semibold">选择起点</h3><div className="grid gap-3 sm:grid-cols-2">{templates.map(({ id, icon: Icon, title, description }) => <Button key={id} variant="outline" className="h-auto justify-start gap-3 px-4 py-5" onClick={() => onTemplate(id)}><Icon /><span className="flex flex-col items-start gap-1"><span>{title}</span><span className="text-xs font-normal text-muted-foreground">{description}</span></span></Button>)}</div></div>
    <div><h3 className="mb-3 text-sm font-semibold">已保存的草稿 · {drafts.length}</h3>{drafts.length ? <div className="flex flex-col gap-3">{drafts.map(draft => <div key={draft.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-4"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{draft.title || '未命名草稿'}</p><p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{draft.content.slice(0, 160) || '还没有正文'}</p><p className="mt-2 text-xs text-muted-foreground">{formatRelativeTime(draft.updatedAt / 1000)} · {draft.content.length} 字</p></div><div className="flex gap-2"><Button variant="outline" size="sm" aria-label={`恢复草稿 ${draft.title || '未命名草稿'}`} onClick={() => onRestore(draft.id)}>继续编辑</Button><Button variant="ghost" size="sm" aria-label={`删除草稿 ${draft.title || '未命名草稿'}`} onClick={() => onRemove(draft)}>删除</Button></div></div>)}</div> : <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">当前浏览器还没有草稿。编辑新笔记时会自动保留，也可以点击“存为草稿”。</p>}</div>
    <p className="text-xs leading-6 text-muted-foreground">草稿仅在当前账号、当前浏览器中保留。点击“创建”后，笔记才会同步到资料库。</p>
  </div></section>
}
