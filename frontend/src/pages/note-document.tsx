import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import type { ExposeParam } from 'md-editor-rt'
import { ArrowLeft, Check, CheckCheck, Clock, Columns2, Copy, Download, Eye, FileText, ImagePlus, Info, ListTree, LoaderCircle, Maximize2, Minimize2, MoreHorizontal, Paperclip, PencilLine, Save, Settings2, Tags, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn, copyText, formatBytes, formatDate, splitTags } from '@/lib/utils'
import { downloadFile, readPreference, writePreference } from '@/lib/preferences'
import { MarkdownEditor, type EditorMode } from '@/components/markdown'
import { useCurrentUser } from '@/context/current-user'
import { saveNewDraft, removeNewDraft } from '@/lib/note-drafts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Progress } from '@/components/ui/progress'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/confirm-dialog'

type Draft = { title: string; content: string; tags: string }
type Upload = { id: string; file: File; progress: number; status: 'uploading' | 'done' | 'error' | 'cancelled'; message?: string }
const empty: Draft = { title: '', content: '', tags: '' }
const equal = (a: Draft, b: Draft) => a.title === b.title && a.content === b.content && a.tags === b.tags
const draftKey = (id: string) => `sv-note-draft:${id}`
function readDraft(id: string): Draft | null {
  try { const value = JSON.parse(sessionStorage.getItem(draftKey(id)) ?? 'null'); return value && typeof value.title === 'string' && typeof value.content === 'string' && typeof value.tags === 'string' ? value : null } catch { return null }
}
function cacheDraft(id: string, value: Draft | null) {
  try { value ? sessionStorage.setItem(draftKey(id), JSON.stringify(value)) : sessionStorage.removeItem(draftKey(id)) } catch { /* Native unload protection still works if storage is unavailable. */ }
}

export function NoteDocument({ id, draftId, initialDraft, startEditing = false }: { id: string; draftId?: string; initialDraft?: Draft; startEditing?: boolean }) {
  const creating = id === 'new'
  const user = useCurrentUser()
  const navigate = useNavigate()
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ['post', id], queryFn: () => api.post(id), enabled: !creating })
  const [draft, setDraft] = useState<Draft>(() => creating && initialDraft ? { title: initialDraft.title, content: initialDraft.content, tags: initialDraft.tags } : empty)
  const [saved, setSaved] = useState<Draft>(empty)
  const [loaded, setLoaded] = useState(creating)
  const [restored, setRestored] = useState(false)
  const [draftError, setDraftError] = useState('')
  const created = useRef(false)
  const [mode, setMode] = useState<EditorMode>(creating || startEditing ? window.matchMedia('(max-width: 767px)').matches ? 'edit' : 'split' : 'preview')
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [autoSave, setAutoSave] = useState(() => readPreference('sv-note-autosave', true))
  const [focusMode, setFocusMode] = useState(false)
  const [propertiesOpen, setPropertiesOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(0)
  const [uploads, setUploads] = useState<Upload[]>([])
  const busy = useRef(false)
  const mounted = useRef(true)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const editor = useRef<ExposeParam>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const controllers = useRef(new Map<string, AbortController>())
  const documentRoot = useRef<HTMLDivElement>(null)
  const dirty = loaded && !equal(draft, saved)
  const validTitle = draft.title.trim().length > 0 && Array.from(draft.title.trim()).length <= 200
  const uploading = uploads.some((u) => u.status === 'uploading')
  const characters = Array.from(draft.content).length
  const headings = useMemo(() => { let fence = false; return draft.content.split('\n').flatMap((line) => { if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return [] } const match = !fence && line.match(/^(#{1,6})\s+(.+)/); return match ? [{ level: match[1].length, text: match[2].replace(/[*`]/g, '') }] : [] }) }, [draft.content])

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controllers.current.forEach((c) => c.abort()) } }, [])
  useEffect(() => { if (startEditing) setMode(window.matchMedia('(max-width: 767px)').matches ? 'edit' : 'split') }, [startEditing])
  useEffect(() => {
    if (loaded || !detail.data) return
    const value = { title: detail.data.title, content: detail.data.content, tags: detail.data.tags }
    const recovered = readDraft(id)
    setSaved(value); setDraft(recovered ?? value); setUpdatedAt(detail.data.updatedAt); setRestored(!!recovered && !equal(recovered, value)); setLoaded(true)
  }, [detail.data, id, loaded])
  const persistDraft = useCallback((value: Draft) => {
    if (!creating || !draftId || created.current) return
    saveNewDraft(user.id, draftId, value)
  }, [creating, draftId, user.id])
  useEffect(() => {
    if (!loaded) return
    if (!creating) { cacheDraft(id, dirty ? draft : null); return }
    const timer = window.setTimeout(() => {
      try { persistDraft(draft); setDraftError('') }
      catch { setDraftError('浏览器未能保存草稿，请点击“创建”保存到资料库，或导出 Markdown。') }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [id, draft, loaded, dirty, creating, persistDraft])
  useEffect(() => {
    const flush = () => { try { persistDraft(draftRef.current) } catch { /* Keep unload protection active. */ } }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [persistDraft])
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (dirty || uploading) { e.preventDefault(); e.returnValue = '' } }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [dirty, uploading])

  const save = useCallback(async (automatic = false) => {
    if (!validTitle || busy.current || !dirty || uploading) return
    busy.current = true; setSaving(true); setSaveError('')
    const snapshot = { title: draft.title.trim(), content: draft.content, tags: draft.tags.trim() }
    try {
      const result = creating ? await api.createPost(snapshot) : await api.updatePost(id, snapshot)
      client.setQueryData(['post', String(result.id)], result)
      client.invalidateQueries({ queryKey: ['posts'] })
      if (creating) {
        if (!equal(draftRef.current, draft)) cacheDraft(String(result.id), draftRef.current)
        created.current = true
        if (draftId) { try { removeNewDraft(user.id, draftId) } catch { /* Server copy is already saved. */ } }
      } else if (equal(draftRef.current, draft)) cacheDraft(id, null)
      if (!mounted.current) return
      setSaved(snapshot); setUpdatedAt(result.updatedAt); setRestored(false)
      setDraft((current) => equal(current, draft) ? snapshot : current)
      if (!automatic) toast.success(creating ? '笔记已创建' : '笔记已保存')
      if (creating) navigate(`/posts/${result.id}/edit`, { replace: true })
    } catch (error) {
      if (mounted.current) { const message = error instanceof Error ? error.message : '保存失败'; setSaveError(message); if (!automatic) toast.error(message) }
    } finally { busy.current = false; if (mounted.current) setSaving(false) }
  }, [client, creating, dirty, draft, id, navigate, validTitle, uploading, draftId, user.id])
  useEffect(() => {
    if (!autoSave || creating || !dirty || !validTitle || saving || saveError || uploading) return
    const timer = window.setTimeout(() => void save(true), 1300)
    return () => window.clearTimeout(timer)
  }, [autoSave, creating, dirty, validTitle, saving, save, saveError, uploading])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save() } if (e.key === 'Escape') setFocusMode(false) }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [save])

  function change(value: Partial<Draft>) { setSaveError(''); setDraft((old) => ({ ...old, ...value })) }
  function insert(markdown: string) { if (editor.current && modeRef.current !== 'preview') editor.current.insert(() => ({ targetValue: `\n${markdown}\n` })); else setDraft((old) => ({ ...old, content: old.content + `\n${markdown}\n` })) }
  async function uploadFiles(files: File[]) {
    const cfg = await api.storageSettings().catch((error) => { toast.error(error.message); return null })
    if (!cfg?.configured) { if (cfg) toast.error('请先在「设置 → 图片与附件」配置 R2'); return }
    if (!mounted.current) return
    const jobs = files.map((file) => ({ id: crypto.randomUUID(), file, progress: 0, status: 'uploading' as const }))
    setUploads((old) => [...old, ...jobs])
    jobs.forEach((job) => controllers.current.set(job.id, new AbortController()))
    for (const job of jobs) {
      if (!mounted.current) break
      const controller = controllers.current.get(job.id)!
      const update = (changes: Partial<Upload>) => { if (mounted.current) setUploads((old) => old.map((u) => u.id === job.id ? { ...u, ...changes } : u)) }
      if (controller.signal.aborted) { update({ status: 'cancelled' }); controllers.current.delete(job.id); continue }
      try {
        const result = await api.uploadAttachment(job.file, (progress) => update({ progress }), controller.signal)
        if (!mounted.current) return
        const label = result.name.replace(/[\[\]\\]/g, '\\$&')
        insert(`${result.mimeType.startsWith('image/') ? '!' : ''}[${label}](<${result.url}>)`)
        update({ status: 'done', progress: 100 })
      } catch (error) { update({ status: error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'error', message: error instanceof Error ? error.message : '上传失败' }) } finally { controllers.current.delete(job.id) }
    }
  }
  async function duplicate() { try { const result = await api.createPost({ ...draft, title: `${draft.title || '未命名笔记'} · 副本`.slice(0, 200) }); client.invalidateQueries({ queryKey: ['posts'] }); navigate(`/posts/${result.id}/edit`); toast.success('笔记副本已创建') } catch (e) { toast.error(e instanceof Error ? e.message : '创建副本失败') } }
  async function remove() { setDeleting(true); try { await api.deletePost(id); cacheDraft(id, null); client.removeQueries({ queryKey: ['post', id] }); client.invalidateQueries({ queryKey: ['posts'] }); toast.success('笔记已删除'); navigate('/posts') } catch (e) { toast.error(e instanceof Error ? e.message : '删除失败') } finally { setDeleting(false) } }
  function jumpToHeading(index: number) { const el = documentRoot.current?.querySelectorAll('.md-editor-preview h1, .md-editor-preview h2, .md-editor-preview h3, .md-editor-preview h4, .md-editor-preview h5, .md-editor-preview h6')[index]; if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); else { setMode('preview'); toast.info('已切换为阅读模式，请点击目录跳转') } }

  if (!loaded) return <section className="note-document p-8">{detail.isError ? <div><p className="text-sm text-destructive">{detail.error.message}</p><Button variant="outline" className="mt-4" asChild><Link to="/posts">返回笔记空间</Link></Button></div> : <div className="flex flex-col gap-5"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-6 w-1/3" /><Skeleton className="h-64" /></div>}</section>
  const status = saving ? '正在保存…' : saveError ? '保存失败，草稿已保留' : creating ? '新笔记草稿' : dirty ? '有未保存修改' : '所有修改已保存'
  const properties = <FieldGroup><Field><FieldLabel htmlFor={`note-tags-${id}`}>笔记标签</FieldLabel><Input id={`note-tags-${id}`} value={draft.tags} onChange={(e) => change({ tags: e.target.value })} placeholder="部署, 学习, 灵感" maxLength={500} /><FieldDescription>用中英文逗号分隔，方便快速查找。</FieldDescription></Field><Field orientation="horizontal"><div className="flex-1"><FieldLabel htmlFor={`auto-save-${id}`}>自动保存</FieldLabel><FieldDescription>编辑已有笔记时自动保存修改。</FieldDescription></div><Switch id={`auto-save-${id}`} checked={autoSave} onCheckedChange={(v) => { setAutoSave(v); writePreference('sv-note-autosave', v) }} /></Field><div className="flex flex-col gap-3 text-xs text-muted-foreground"><p>正文 {characters.toLocaleString()} 字 · 约 {Math.max(1, Math.ceil(characters / 400))} 分钟阅读</p>{detail.data && <p>创建于 {formatDate(detail.data.createdAt)}</p>}{updatedAt > 0 && <p>更新于 {formatDate(updatedAt)}</p>}<p>支持任意格式附件，应用层不限制上传大小。</p></div></FieldGroup>
  return <div ref={documentRoot} className={cn('note-document', focusMode && 'fixed inset-0 z-40')}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 lg:px-6"><div className="flex items-center gap-2"><Button variant="ghost" size="icon" aria-label="返回笔记列表" asChild className="md:hidden"><Link to="/posts"><ArrowLeft /></Link></Button><span className={cn('flex items-center gap-1.5 text-xs', saveError ? 'text-destructive' : 'text-muted-foreground')} role="status">{saving ? <LoaderCircle className="size-3.5 animate-spin" /> : dirty ? <Clock className="size-3.5" /> : <CheckCheck className="size-3.5 text-success" />}<span className="hidden lg:inline">{status}</span></span></div><div className="flex flex-wrap items-center justify-end gap-2">{creating && <Button variant="outline" size="sm" onClick={() => navigate('/posts/new')}>草稿与模板</Button>}<ToggleGroup type="single" value={mode} variant="outline" size="sm" aria-label="笔记编辑模式" onValueChange={(v) => { if (v) setMode(v as EditorMode) }}><ToggleGroupItem value="preview" aria-label="阅读模式"><Eye /><span className="hidden xl:inline">阅读</span></ToggleGroupItem><ToggleGroupItem value="edit" aria-label="编辑模式"><PencilLine /><span className="hidden xl:inline">编辑</span></ToggleGroupItem><ToggleGroupItem value="split" aria-label="分栏预览"><Columns2 /><span className="hidden xl:inline">分栏</span></ToggleGroupItem></ToggleGroup><Button variant="ghost" size="icon" aria-label={focusMode ? '退出专注模式' : '进入专注模式'} onClick={() => setFocusMode((v) => !v)}>{focusMode ? <Minimize2 /> : <Maximize2 />}</Button>{creating && <Button variant="outline" size="sm" onClick={() => { try { persistDraft(draft); setDraftError(''); toast.success('草稿已保存到此浏览器') } catch { setDraftError('浏览器未能保存草稿，请创建笔记或导出 Markdown。') } }}>存为草稿</Button>}<Button size="sm" disabled={!validTitle || saving || !dirty || uploading} onClick={() => void save()}>{saving ? <LoaderCircle className="animate-spin" /> : <Save />}{creating ? '创建' : '保存'}</Button><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="笔记更多操作"><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup><DropdownMenuItem onSelect={() => setPropertiesOpen(true)}><Settings2 />笔记属性</DropdownMenuItem><DropdownMenuItem onSelect={() => setOutlineOpen(true)}><ListTree />文章目录</DropdownMenuItem><DropdownMenuItem onSelect={() => downloadFile(`${draft.title || '未命名笔记'}.md`, draft.content)}><Download />导出 Markdown</DropdownMenuItem><DropdownMenuItem onSelect={() => copyText(draft.content).then(() => toast.success('Markdown 已复制')).catch(() => toast.error('复制失败'))}><Copy />复制 Markdown</DropdownMenuItem><DropdownMenuItem onSelect={() => void duplicate()}><FileText />创建副本</DropdownMenuItem></DropdownMenuGroup>{!creating && <><DropdownMenuSeparator /><DropdownMenuGroup><DropdownMenuItem className="text-destructive" onSelect={() => setDeleteOpen(true)}><Trash2 />删除笔记</DropdownMenuItem></DropdownMenuGroup></>}</DropdownMenuContent></DropdownMenu></div></div>
    {restored && <div className="flex items-center gap-2 border-b bg-primary/5 px-6 py-2 text-xs"><Info className="size-3.5 text-primary" /><span className="flex-1">已恢复这个浏览器中未保存的草稿。</span><Button size="sm" variant="ghost" onClick={() => { setDraft(saved); setRestored(false); cacheDraft(id, null) }}>使用已保存版本</Button><Button variant="ghost" size="icon" aria-label="关闭草稿提示" onClick={() => setRestored(false)}><X /></Button></div>}
    {draftError && <Alert variant="destructive"><AlertDescription>{draftError}</AlertDescription></Alert>}
    {saveError && <div className="flex flex-wrap items-center gap-2 border-b bg-destructive/5 px-6 py-2 text-xs text-destructive"><span className="flex-1">{saveError}</span><Button size="sm" variant="outline" onClick={() => void save()}>重新保存</Button></div>}
    <div className="flex flex-col gap-3 border-b px-5 py-5 lg:px-7"><label htmlFor={`note-title-${id}`} className="sr-only">笔记标题</label><input id={`note-title-${id}`} className="note-title-input" value={draft.title} onChange={(e) => change({ title: e.target.value })} placeholder="给这篇笔记起个名字…" maxLength={200} readOnly={mode === 'preview'} /><div className="flex flex-wrap items-center gap-2"><span className="note-meta-item"><FileText className="size-3.5" />Markdown</span><span className="text-muted-foreground/40">·</span><span className="note-meta-item">{characters.toLocaleString()} 字</span><span className="text-muted-foreground/40">·</span>{splitTags(draft.tags).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}<Button variant="ghost" size="sm" onClick={() => setPropertiesOpen(true)}><Tags />{draft.tags ? '编辑标签' : '添加标签'}</Button></div></div>
    <div className="flex min-h-0 flex-1"><div className="flex min-h-0 min-w-0 flex-1 flex-col" onDragOverCapture={(e) => { if (mode !== 'preview' && e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDropCapture={(e) => { if (mode === 'preview') return; const files = Array.from(e.dataTransfer.files); if (files.length) { e.preventDefault(); e.stopPropagation(); void uploadFiles(files) } }} onPasteCapture={(e) => { const files = Array.from(e.clipboardData.files); if (mode !== 'preview' && files.length) { e.preventDefault(); e.stopPropagation(); void uploadFiles(files) } }}>
      {mode !== 'preview' && <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2"><Button variant="ghost" size="sm" onClick={() => imageInput.current?.click()}><ImagePlus />插入图片</Button><Button variant="ghost" size="sm" onClick={() => fileInput.current?.click()}><Paperclip />上传附件</Button><span className="ml-auto hidden text-xs text-muted-foreground lg:block">也可以粘贴或拖入 · 任意格式 · 不限大小</span></div>}
      <MarkdownEditor id={`note-editor-${id}`} editorRef={editor} value={draft.content} onChange={(content) => change({ content })} onSave={() => void save()} mode={mode} showPreviewControls={false} height="100%" />
      {uploads.length > 0 && <div className="max-h-48 shrink-0 overflow-y-auto border-t p-3"><div className="mb-2 flex items-center justify-between text-xs text-muted-foreground"><span>附件上传 · {uploads.filter((u) => u.status === 'done').length} 已完成</span><Button variant="ghost" size="sm" disabled={uploading} onClick={() => setUploads([])}>清除已完成</Button></div><div className="flex flex-col gap-2">{uploads.map((u) => <div className="attachment-row" key={u.id}><Paperclip className="size-4 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{u.file.name}<span className="ml-2 text-muted-foreground">{formatBytes(u.file.size)}</span></p>{u.status === 'uploading' ? <div className="mt-2 flex items-center gap-2"><Progress value={u.progress} className="h-1.5" /><span className="shrink-0 text-[11px] text-muted-foreground">{u.progress === 100 ? '传入 R2…' : `${u.progress}%`}</span></div> : <p className={cn('mt-1 text-[11px]', u.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{u.status === 'done' ? '已插入笔记' : u.message || '上传已取消'}</p>}</div>{u.status === 'done' ? <Check className="size-4 text-success" /> : u.status === 'uploading' ? <Button variant="ghost" size="icon" aria-label={`取消上传 ${u.file.name}`} onClick={() => controllers.current.get(u.id)?.abort()}><X /></Button> : <Button variant="outline" size="sm" onClick={() => { setUploads((old) => old.filter((job) => job.id !== u.id)); void uploadFiles([u.file]) }}>重试</Button>}</div>)}</div></div>}
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-2 text-[11px] text-muted-foreground"><span>{saving ? '保存中…' : creating ? draftError ? '草稿尚未保存，请保留此页面' : '草稿自动保存在此浏览器，创建后同步到资料库' : dirty ? '草稿保留在此浏览器会话' : '已同步到资料库'}</span><span className="flex items-center gap-1.5"><Clock className="size-3" />约 {Math.max(1, Math.ceil(characters / 400))} 分钟阅读</span></footer>
    </div><aside className={cn('notes-outline', focusMode && 'hidden')}><div><h3 className="mb-4 flex items-center gap-2 text-xs font-semibold"><ListTree className="size-4" />文章目录</h3>{headings.length ? <div className="flex flex-col gap-1">{headings.map((h, i) => <button key={i} onClick={() => jumpToHeading(i)} className="truncate rounded-md py-1.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground" style={{ paddingLeft: Math.min(h.level - 1, 3) * 10 + 8 }}>{h.text}</button>)}</div> : <p className="text-xs leading-6 text-muted-foreground">使用 Markdown 标题，为笔记建立清晰的目录。</p>}</div><div className="mt-auto rounded-xl border bg-muted/40 p-3"><Paperclip className="mb-2 size-4 text-primary" /><p className="text-xs font-medium">不止于文字</p><p className="mt-1 text-xs leading-5 text-muted-foreground">图片、文档、压缩包，都可以拖进笔记。</p></div></aside></div>
    <input type="file" multiple accept="image/*" ref={imageInput} className="hidden" aria-label="选择笔记图片" onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} /><input type="file" multiple ref={fileInput} className="hidden" aria-label="选择笔记附件" onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    <Sheet open={propertiesOpen} onOpenChange={setPropertiesOpen}><SheetContent className="w-full sm:max-w-md"><SheetHeader><SheetTitle>笔记属性</SheetTitle><SheetDescription>管理标签、保存偏好与文档信息。</SheetDescription></SheetHeader><div className="overflow-y-auto px-5 py-3">{properties}</div></SheetContent></Sheet>
    <Sheet open={outlineOpen} onOpenChange={setOutlineOpen}><SheetContent className="w-full sm:max-w-md"><SheetHeader><SheetTitle>文章目录</SheetTitle><SheetDescription>按标题快速跳转到笔记中的内容。</SheetDescription></SheetHeader><div className="flex flex-col gap-2 overflow-y-auto px-5">{headings.length ? headings.map((heading, index) => <Button key={index} variant="ghost" className="justify-start whitespace-normal text-left" onClick={() => { setOutlineOpen(false); window.setTimeout(() => jumpToHeading(index), 220) }}>{heading.text}</Button>) : <p className="text-sm text-muted-foreground">使用 Markdown 标题建立目录。</p>}</div></SheetContent></Sheet>
    <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="删除这篇笔记？" description="笔记正文将永久删除。已上传的 R2 附件仍保留在存储桶中。" confirmText="删除笔记" destructive loading={deleting} onConfirm={() => void remove()} />
  </div>
}
