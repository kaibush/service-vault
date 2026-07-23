import { useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Bold, Code2, Heading2, Link, List, Quote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

export function Markdown({ value }: { value: string }) {
  if (!value.trim()) return <p className="text-sm text-muted-foreground">暂无详细备注。</p>
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer">{children}</a>,
        }}
      >
        {value}
      </ReactMarkdown>
    </div>
  )
}

type EditorProps = {
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  name?: string
}

export function MarkdownEditor({ value, onChange, onBlur, name }: EditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null)

  const insert = (before: string, after = '', fallback = '文字') => {
    const element = ref.current
    if (!element) return
    const start = element.selectionStart
    const end = element.selectionEnd
    const selected = value.slice(start, end) || fallback
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`
    onChange(next)
    requestAnimationFrame(() => {
      element.focus()
      element.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  return (
    <div className="overflow-hidden rounded-md border bg-background">
      <div className="flex flex-wrap gap-1 border-b bg-muted/40 p-1.5">
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="二级标题" onClick={() => insert('## ', '', '标题')}><Heading2 className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="粗体" onClick={() => insert('**', '**')}><Bold className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="链接" onClick={() => insert('[', '](https://)', '链接文字')}><Link className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="列表" onClick={() => insert('- ', '', '列表项')}><List className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="引用" onClick={() => insert('> ', '', '引用内容')}><Quote className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="代码" onClick={() => insert('`', '`', '代码')}><Code2 className="h-4 w-4" /></Button>
      </div>
      <Textarea ref={ref} name={name} value={value} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} className="min-h-64 resize-y rounded-none border-0 focus-visible:ring-0 focus-visible:ring-offset-0" placeholder="支持 Markdown，可记录部署命令、注意事项、续费信息等……" />
    </div>
  )
}
