import { useParams } from 'react-router-dom'
import { NotesWorkspace } from '@/pages/notes-workspace'

export function PostDetailPage() {
  const { id } = useParams()
  return (
    <div className="flex h-full min-h-0 flex-1">
      <NotesWorkspace selectedId={id} />
    </div>
  )
}
