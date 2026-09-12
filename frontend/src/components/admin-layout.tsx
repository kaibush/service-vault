import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Boxes, KeyRound, LogOut, Menu, NotebookPen, PanelLeftClose, PanelLeftOpen, Plus, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, setCSRF } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/logo'
import { ThemeSwitch } from '@/components/theme-switch'
import { CommandPalette } from '@/components/command-palette'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const navItems = [
  { to: '/', label: '服务', icon: Boxes },
  { to: '/posts', label: '笔记', icon: NotebookPen },
  { to: '/security', label: '安全', icon: KeyRound },
]

const collapsedKey = 'sv-sidebar-collapsed'

function readCollapsed() {
  try {
    return localStorage.getItem(collapsedKey) === '1'
  } catch {
    return false
  }
}

function pageTitle(pathname: string) {
  if (pathname.startsWith('/posts')) return '笔记'
  if (pathname.startsWith('/security')) return '安全设置'
  if (pathname.startsWith('/services/new')) return '新增服务'
  if (pathname.includes('/edit')) return '编辑服务'
  if (pathname.startsWith('/services/')) return '服务详情'
  return '服务'
}

export function AdminLayout({ onLoggedOut }: { onLoggedOut: (csrfToken: string) => void }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const inPosts = location.pathname.startsWith('/posts')
  const createTarget = inPosts ? '/posts/new' : '/services/new'
  const createLabel = inPosts ? '新增笔记' : '新增服务'

  useEffect(() => {
    try {
      localStorage.setItem(collapsedKey, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
    <div className="flex h-svh flex-col overflow-hidden bg-background">
      <header className="flex h-[var(--app-header-height)] shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
        <Button variant="ghost" size="icon" className="size-8 lg:hidden" onClick={() => setMobileOpen(true)}>
          <Menu className="size-4" />
          <span className="sr-only">打开导航</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="hidden size-8 lg:inline-flex"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          <span className="sr-only">{collapsed ? '展开菜单' : '折叠菜单'}</span>
        </Button>
        <Link to="/" className="flex min-w-0 items-center gap-2">
          <Logo className="size-7" />
          <span className="truncate text-base font-semibold tracking-tight">Service Vault</span>
        </Link>
        <span className="hidden text-sm text-muted-foreground sm:inline">/</span>
        <span className="hidden truncate text-sm text-muted-foreground sm:inline">{pageTitle(location.pathname)}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-9 items-center gap-2 rounded-lg border bg-muted/40 px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted md:inline-flex"
          >
            <Search className="size-3.5" />
            <span>搜索</span>
            <span className="ml-4 flex items-center gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          <Button variant="ghost" size="icon" className="size-8 md:hidden" onClick={() => setPaletteOpen(true)}>
            <Search className="size-4" />
            <span className="sr-only">搜索</span>
          </Button>
          <Button asChild size="sm" className="gap-1">
            <Link to={createTarget}>
              <Plus className="size-3.5" />
              <span className="hidden sm:inline">{createLabel}</span>
            </Link>
          </Button>
          <ThemeSwitch />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8" onClick={logout}>
                <LogOut className="size-4" />
                <span className="sr-only">安全退出</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>安全退出</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {mobileOpen && (
          <button
            className="fixed inset-0 z-40 bg-black/30 lg:hidden"
            aria-label="关闭菜单"
            onClick={() => setMobileOpen(false)}
          />
        )}

        <aside
          className={cn(
            'fixed inset-y-[var(--app-header-height)] left-0 z-50 flex flex-col border-r bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 lg:static lg:inset-auto lg:translate-x-0',
            mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
            collapsed ? 'w-60 lg:w-14' : 'w-60',
          )}
        >
          <div className="flex items-center justify-between px-3 py-2 lg:hidden">
            <span className="text-xs font-medium text-muted-foreground">导航</span>
            <Button variant="ghost" size="icon" className="size-8" onClick={() => setMobileOpen(false)}>
              <X className="size-4" />
            </Button>
          </div>
          <nav className={cn('flex-1 space-y-0.5 px-2 py-2', collapsed && 'lg:px-1.5')}>
            <p className={cn('px-2 pb-1.5 text-xs font-medium tracking-wider text-muted-foreground/70 uppercase', collapsed && 'lg:hidden')}>
              工作区
            </p>
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavItem
                key={to}
                to={to}
                label={label}
                icon={Icon}
                collapsed={collapsed}
                onNavigate={() => setMobileOpen(false)}
              />
            ))}
          </nav>
        </aside>

        <main className={cn('min-w-0 flex-1', inPosts ? 'flex min-h-0 flex-col overflow-hidden' : 'overflow-auto')}>
          <div className={cn(inPosts ? 'flex min-h-0 flex-1 flex-col' : 'px-3 py-3 sm:px-4 sm:py-4')}>
            <Outlet />
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}

function NavItem({
  to,
  label,
  icon: Icon,
  collapsed,
  onNavigate,
}: {
  to: string
  label: string
  icon: typeof Boxes
  collapsed: boolean
  onNavigate: () => void
}) {
  const link = (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex h-9 items-center gap-2 rounded-lg px-2 text-sm transition-colors',
          collapsed && 'lg:justify-center lg:px-0',
          isActive
            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        )
      }
    >
      <Icon className="size-4 shrink-0" />
      <span className={cn(collapsed && 'lg:hidden')}>{label}</span>
    </NavLink>
  )

  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}
