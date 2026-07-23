import { FormEvent, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FileText, Search } from 'lucide-react'
import { api } from '@/lib/api'
import { formatDate, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export function PostsPage() {
  const [draftSearch, setDraftSearch] = useState('')
  const [search, setSearch] = useState('')
  const list = useQuery({ queryKey: ['posts', search], queryFn: () => api.posts(search) })
  const posts = list.data?.posts ?? []
  const submit = (event: FormEvent) => { event.preventDefault(); setSearch(draftSearch.trim()) }

  return (
    <>
      <div className="page-header">
        <div><h1 className="page-title">笔记</h1><p className="page-description">私人写作与备忘，支持 Markdown。</p></div>
      </div>

      <Card className="mb-6">
        <CardContent className="p-4">
          <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} placeholder="搜索标题、正文或标签……" /></div>
            <Button type="submit">搜索</Button>
          </form>
        </CardContent>
      </Card>

      {list.isLoading ? (
        <div className="space-y-3">{[1, 2, 3].map((item) => <div key={item} className="h-24 animate-pulse rounded-xl border bg-muted" />)}</div>
      ) : posts.length === 0 ? (
        <Card className="border-dashed"><CardContent className="flex min-h-72 flex-col items-center justify-center text-center"><div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted"><FileText className="h-7 w-7 text-muted-foreground" /></div><h2 className="font-semibold">还没有笔记</h2><p className="mt-1 max-w-sm text-sm text-muted-foreground">点击右上角的“新增笔记”开始写第一篇，或清除搜索条件。</p></CardContent></Card>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <Card key={post.id} className="transition-all hover:-translate-y-0.5 hover:shadow-soft">
              <CardContent className="p-5">
                <Link to={`/posts/${post.id}`} className="block">
                  <div className="flex items-start gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><FileText className="h-5 w-5" /></div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-semibold hover:text-primary">{post.title}</h2>
                      {post.excerpt && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{post.excerpt}</p>}
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{formatDate(post.updatedAt)}</span>
                        {splitTags(post.tags).slice(0, 5).map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}
                      </div>
                    </div>
                  </div>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
