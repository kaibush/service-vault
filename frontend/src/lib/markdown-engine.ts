import { config, MdEditor as Editor, MdPreview as Preview, type EditorProps, type MdPreviewProps, type ExposeParam } from 'md-editor-rt'
import DOMPurify from 'dompurify'
import highlight from 'highlight.js/lib/common'
import katex from 'katex'
import screenfull from 'screenfull'
import Cropper from 'cropperjs'
import cropperCSS from 'cropperjs/dist/cropper.css?url'
import githubLight from 'highlight.js/styles/github.css?url'
import githubDark from 'highlight.js/styles/github-dark.css?url'
import katexCSS from 'katex/dist/katex.min.css?url'
import 'md-editor-rt/lib/style.css'
import { createElement, forwardRef, useCallback, useEffect, useRef } from 'react'

let mermaidOptions: import('mermaid').MermaidConfig = {}
const lazyMermaid = {
  initialize(options: import('mermaid').MermaidConfig) { mermaidOptions = options },
  async render(...args: Parameters<typeof import('mermaid')['default']['render']>) {
    const { default: mermaid } = await import('mermaid')
    mermaid.initialize(mermaidOptions)
    return mermaid.render(...args)
  },
}

config({
  editorExtensions: {
    highlight: { instance: highlight, css: { github: { light: githubLight, dark: githubDark } } },
    katex: { instance: katex, css: katexCSS },
    mermaid: { instance: lazyMermaid },
    screenfull: { instance: screenfull },
    cropper: { instance: Cropper, css: cropperCSS },
  },
  markdownItConfig: (md) => { md.set({ html: false, breaks: true, linkify: true }) },
  mermaidConfig: (base) => ({ ...base, securityLevel: 'strict', startOnLoad: false, htmlLabels: false, flowchart: { ...base.flowchart, htmlLabels: false } }),
  katexConfig: (base) => ({ ...base, trust: false, strict: 'warn' }),
  editorConfig: { renderDelay: 180, zIndex: 50 },
})

function sanitize(html: string) {
  return DOMPurify.sanitize(html, { ADD_TAGS: ['math', 'semantics', 'annotation'], ADD_ATTR: ['target'], FORBID_TAGS: ['iframe', 'form', 'script'] })
}

type ControlledEditorProps = EditorProps & { mode?: 'preview' | 'edit' | 'split' }

export const MdEditor = forwardRef<ExposeParam, ControlledEditorProps>(({ mode, ...props }, ref) => {
  const editor = useRef<ExposeParam | null>(null)
  const attach = useCallback((instance: ExposeParam | null) => {
    editor.current = instance
    if (typeof ref === 'function') ref(instance)
    else if (ref) ref.current = instance
  }, [ref])
  // md-editor-rt only reads preview props when it mounts. Use its public
  // controls for subsequent mode changes, keeping CodeMirror/history alive.
  useEffect(() => {
    if (!mode) return
    editor.current?.toggleHtmlPreview(false)
    editor.current?.togglePreview(mode !== 'edit')
    editor.current?.togglePreviewOnly(mode === 'preview')
  }, [mode])
  return createElement(Editor, { ...props, ref: attach, sanitize, sanitizeMermaid: async (html) => sanitize(html) })
})

export function MdPreview(props: MdPreviewProps) {
  return createElement(Preview, { ...props, sanitize, sanitizeMermaid: async (html) => sanitize(html) })
}
