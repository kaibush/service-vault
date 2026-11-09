import { lazy, Suspense, useId, useState, type Ref } from 'react'
import type { ExposeParam, ToolbarNames, UploadImgEvent } from 'md-editor-rt'
import { ImagePlus, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useTheme } from '@/context/theme-provider'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

const MdEditor = lazy(async () => ({ default: (await import('@/lib/markdown-engine')).MdEditor }))
const MdPreview = lazy(async () => ({ default: (await import('@/lib/markdown-engine')).MdPreview }))
export type EditorMode = 'preview' | 'edit' | 'split'

const toolbars: ToolbarNames[] = [
  'bold', 'italic', 'strikeThrough', '-', 'title', 'quote', 'unorderedList', 'orderedList', 'task',
  '-', 'codeRow', 'code', 'link', 'image', 'table', 'katex', 'mermaid', '-', 'revoke', 'next', '=', 'pageFullscreen', 'catalog',
]

type EditorProps = {
  value: string
  onChange: (value: string) => void
  onSave?: (value: string) => void
  placeholder?: string
  className?: string
  height?: string
  mode?: EditorMode
  showPreviewControls?: boolean
  id?: string
  editorRef?: Ref<ExposeParam>
}

export function MarkdownEditor({ value, onChange, onSave, placeholder, className, height = '100%', mode = 'split', showPreviewControls = true, id, editorRef }: EditorProps) {
  const { resolved } = useTheme()
  const reactId = useId().replace(/:/g, '')
  const [uploading, setUploading] = useState(0)
  const editorId = id ?? `vault-editor-${reactId}`
  const uploadImages: UploadImgEvent = async (files, callback) => {
    setUploading(files.length)
    const uploaded: { url: string; alt: string; title: string }[] = []
    try {
      const cfg = await api.storageSettings()
      if (!cfg.configured) { toast.error('请先在「设置 → 图片与附件」配置 R2 图床'); return }
      for (const file of files) {
        const result = await api.uploadImage(file)
        const name = result.name.replace(/[\[\]"\\]/g, '')
        uploaded.push({ url: result.url, alt: name, title: name })
        setUploading((remaining) => Math.max(0, remaining - 1))
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '图片上传失败，请重试')
    } finally {
      if (uploaded.length) { callback(uploaded); toast.success(`已插入 ${uploaded.length} 张图片`) }
      setUploading(0)
    }
  }
  return (
    <div className={cn('vault-md-editor relative h-full min-h-0', mode === 'preview' && 'is-reading', className)} style={{ height }}>
      <Suspense fallback={<Skeleton className="h-full min-h-60 w-full rounded-xl" />}>
        {mode === 'preview' ? (
          <MdPreview id={editorId} language="zh-CN" theme={resolved} previewTheme="github" codeTheme="github" modelValue={value} noEcharts className="vault-md-preview h-full overflow-auto" />
        ) : (
          <MdEditor ref={editorRef} id={editorId} language="zh-CN" theme={resolved} previewTheme="github" codeTheme="github"
            modelValue={value} onChange={onChange} onSave={(next) => onSave?.(next)} onUploadImg={uploadImages}
            placeholder={placeholder ?? '写下你的想法… 支持 Markdown，粘贴或拖入图片即可上传。'}
            toolbars={showPreviewControls ? [...toolbars.slice(0, -1), 'preview', 'previewOnly', 'catalog'] : toolbars}
            preview={mode === 'split'} noPrettier noEcharts noImgZoomIn
            footers={mode === 'split' ? ['markdownTotal', 'scrollSwitch'] : ['markdownTotal']}
            onError={(error) => toast.error(error.message)} style={{ height: '100%' }} />
        )}
      </Suspense>
      {uploading > 0 && <div role="status" className="absolute right-4 bottom-10 flex items-center gap-2 rounded-lg border bg-popover px-4 py-3 text-sm shadow-lg"><LoaderCircle className="size-4 animate-spin text-primary" /><ImagePlus className="size-4 text-muted-foreground" />正在上传图片…</div>}
    </div>
  )
}

export function Markdown({ value, empty = '暂无内容。', className }: { value: string; empty?: string; className?: string }) {
  const { resolved } = useTheme()
  const reactId = useId().replace(/:/g, '')
  if (!value.trim()) return <p className="text-sm text-muted-foreground">{empty}</p>
  return <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}><MdPreview id={`vault-preview-${reactId}`} language="zh-CN" theme={resolved} previewTheme="github" codeTheme="github" modelValue={value} noEcharts className={cn('vault-md-preview', className)} /></Suspense>
}
