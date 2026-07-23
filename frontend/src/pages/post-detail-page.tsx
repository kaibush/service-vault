import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Edit3, LoaderCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { formatDate, splitTags } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Markdown } from '@/components/markdown'

export function PostDetailPage() {
  const { id = '' } = useParams()
  const detail = useQuery({ queryKey: ['post', id], queryFn: () => api.post(id) })

  if (detail.isLoading) return <div className="grid min-h-72 place-items-center"><LoaderCircle className="h-7 w-7 animate-spin text-primary" /></div>
  if (detail.isError || !detail.data) return <Card><CardContent className="p-8 text-center"><p>笔记不存在或暂时无法读取。</p><Button asChild variant="outline" className="mt-4"><Link to="/posts">返回列表</Link></Button></CardContent></Card>

  const post = detail.data
  const tags = splitTags(post.tags)
  const created = formatDate(post.createdAt)
  const updated = formatDate(post.updatedAt)

  return (
    <>
      <div className="page-header">
        <div className="min-w-0">
          <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2 gap-2"><Link to="/posts"><ArrowLeft className="h-4 w-4" />返回列表</Link></Button>
          <h1 className="page-title truncate">{post.title}</h1>
          <p className="page-description">发布于 {created}{post.updatedAt !== post.createdAt && ` · 最后修改 ${updated}`}</p>
        </div>
        <Button asChild variant="outline" className="gap-2"><Link to={`/posts/${id}/edit`}><Edit3 className="h-4 w-4" />编辑</Link></Button>
      </div>

      {tags.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-1.5">{tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div>
      )}

      <Card>
        <CardContent className="p-6 sm:p-8"><Markdown value={post.content} /></CardContent>
      </Card>
    </>
  )
}
