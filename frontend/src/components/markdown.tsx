import { lazy, Suspense, useId } from 'react'
import type { ToolbarNames } from 'md-editor-rt'
import { useTheme } from '@/context/theme-provider'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

const MdEditor = lazy(async () => {
  await import('md-editor-rt/lib/style.css')
  const mod = await import('md-editor-rt')
  return { default: mod.MdEditor }
})
const MdPreview = lazy(async () => {
  await import('md-editor-rt/lib/preview.css')
  const mod = await import('md-editor-rt')
  return { default: mod.MdPreview }
})

export type EditorMode = 'preview' | 'edit' | 'split'

const editToolbars: ToolbarNames[] = [
  'bold',
  'underline',
  'italic',
  'strikeThrough',
  '-',
  'title',
  'quote',
  'unorderedList',
  'orderedList',
  'task',
  '-',
  'codeRow',
  'code',
  'link',
  'table',
  '-',
  'revoke',
  'next',
  '=',
  'pageFullscreen',
  'fullscreen',
  'catalog',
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
}

function EditorFallback({ height }: { height?: string }) {
  return <Skeleton className="w-full rounded-xl" style={{ height: height === '100%' ? '100%' : height ?? '24rem' }} />
}

export function MarkdownEditor({
  value,
  onChange,
  onSave,
  placeholder,
  className,
  height = '100%',
  mode = 'split',
  showPreviewControls = true,
}: EditorProps) {
  const { resolved } = useTheme()
  const reactId = useId().replace(/:/g, '')
  const previewOnly = mode === 'preview'
  const split = mode === 'split'
  const toolbars = showPreviewControls
    ? ([...editToolbars.slice(0, -1), 'preview', 'previewOnly', 'catalog'] as ToolbarNames[])
    : editToolbars

  return (
    <div className={cn('vault-md-editor h-full min-h-0', className)}>
      <Suspense fallback={<EditorFallback height={height} />}>
        {previewOnly ? (
          <MdPreview
            id={`vault-preview-${reactId}`}
            language="zh-CN"
            theme={resolved}
            previewTheme="github"
            modelValue={value}
            className="vault-md-preview h-full overflow-auto px-5 py-4"
            style={{ height }}
          />
        ) : (
          <MdEditor
            key={split ? 'split' : 'edit'}
            id={`vault-editor-${reactId}-${split ? 'split' : 'edit'}`}
            language="zh-CN"
            theme={resolved}
            previewTheme="github"
            modelValue={value}
            onChange={onChange}
            onSave={(next) => onSave?.(next)}
            placeholder={placeholder ?? '支持 Markdown，可写标题、列表、表格、代码块和待办……'}
            toolbars={toolbars}
            preview={split}
            footers={split ? ['markdownTotal', 'scrollSwitch'] : ['markdownTotal']}
            style={{ height }}
          />
        )}
      </Suspense>
    </div>
  )
}

export function Markdown({ value, empty = '暂无内容。', className }: { value: string; empty?: string; className?: string }) {
  const { resolved } = useTheme()
  const reactId = useId().replace(/:/g, '')
  if (!value.trim()) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
      <MdPreview
        id={`vault-preview-${reactId}`}
        language="zh-CN"
        theme={resolved}
        previewTheme="github"
        modelValue={value}
        className={cn('vault-md-preview', className)}
      />
    </Suspense>
  )
}
