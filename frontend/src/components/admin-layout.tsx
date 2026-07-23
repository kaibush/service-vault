import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Boxes, KeyRound, LogOut, Menu, Moon, NotebookPen, Plus, ServerCog, Sun, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, setCSRF } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

const navItems = [
  { to: '/', label: '服务卡片', icon: Boxes },
  { to: '/posts', label: '笔记', icon: NotebookPen },
  { to: '/security', label: '安全设置', icon: KeyRound },
]

export function AdminLayout({ onLoggedOut }: { onLoggedOut: (csrfToken: string) => void }) {
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('vault-theme') === 'dark' || (!localStorage.getItem('vault-theme') && matchMedia('(prefers-color-scheme: dark)').matches))
  const navigate = useNavigate()
  const location = useLocation()
  const inPosts = location.pathname.startsWith('/posts')
  const createTarget = inPosts ? '/posts/new' : '/services/new'
  const createLabel = inPosts ? '新增笔记' : '新增服务'

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('vault-theme', dark ? 'dark' : 'light')
  }, [dark])

  const logout = async () => {
    try {
      const result = await api.logout()
      setCSRF(result.csrfToken)
      onLoggedOut(result.csrfToken)
      navigate('/')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '退出失败')
    }
  }

  return (
    <div className="min-h-screen bg-muted/25">
      {open && <button className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm lg:hidden" aria-label="关闭菜单" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r bg-background transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-16 items-center gap-3 border-b px-5">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground"><ServerCog className="h-5 w-5" /></div>
          <div className="min-w-0"><div className="truncate font-semibold">Service Vault</div><div className="text-xs text-muted-foreground">个人服务管理库</div></div>
          <Button variant="ghost" size="icon" className="ml-auto lg:hidden" onClick={() => setOpen(false)}><X className="h-5 w-5" /></Button>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          <p className="px-3 pb-2 pt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">管理</p>
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)} className={({ isActive }) => cn('flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors', isActive ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground')}>
              <Icon className="h-4 w-4" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t p-3">
          <Button variant="ghost" className="w-full justify-start gap-3 text-muted-foreground" onClick={logout}><LogOut className="h-4 w-4" />安全退出</Button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></Button>
          <div className="ml-auto flex items-center gap-2">
            <Button asChild size="sm" className="gap-2"><Link to={createTarget}><Plus className="h-4 w-4" />{createLabel}</Link></Button>
            <Button variant="ghost" size="icon" title="切换主题" onClick={() => setDark((value) => !value)}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</Button>
            <Button variant="ghost" size="icon" title="安全退出" onClick={logout}><LogOut className="h-5 w-5" /></Button>
          </div>
        </header>
        <main className="p-4 sm:p-6 lg:p-8"><Outlet /></main>
      </div>
    </div>
  )
}
