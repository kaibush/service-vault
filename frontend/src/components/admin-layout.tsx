import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import {
  Users,
  Bot,
  KeyRound,
  Plug,
  BookOpen,
  Boxes,
  ChevronRight,
  CircleHelp,
  Cloud,
  Command,
  Folder,
  LogOut,
  NotebookPen,
  Search,
  Settings2,
  ShieldCheck,
  Star,
} from 'lucide-react'
import { toast } from 'sonner'
import { useCurrentUser } from '@/context/current-user'
import { api, setCSRF } from '@/lib/api'
import { cn } from '@/lib/utils'
import { readPreference, writePreference } from '@/lib/preferences'
import { Logo } from '@/components/logo'
import { ThemeSwitch } from '@/components/theme-switch'
import { CommandPalette } from '@/components/command-palette'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Separator } from '@/components/ui/separator'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'

function titleFor(path: string) {
  if (path.startsWith('/users')) return '用户管理'
  if (path.startsWith('/workbench')) return 'Codex 工作台'
  if (path.startsWith('/accounts')) return '账号与密码'
  if (path.startsWith('/projects')) return '项目管理'
  if (path.startsWith('/providers')) return '模型供应商'
  if (path.startsWith('/posts')) return '笔记空间'
  if (path.startsWith('/settings') || path.startsWith('/security'))
    return '工作空间设置'
  if (path === '/services/new') return '新增服务'
  if (path.endsWith('/edit')) return '编辑服务'
  if (path.startsWith('/services/')) return '服务详情'
  return '服务工作台'
}

export function AdminLayout({
  onLoggedOut,
}: {
  onLoggedOut: (csrfToken: string) => void
}) {
  const [open, setOpen] = useState(
    () => !readPreference('sv-sidebar-collapsed', false),
  )
  return (
    <SidebarProvider
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        writePreference('sv-sidebar-collapsed', !value)
      }}
      className="workspace-frame"
    >
      <Workspace onLoggedOut={onLoggedOut} />
    </SidebarProvider>
  )
}

function Workspace({
  onLoggedOut,
}: {
  onLoggedOut: (csrfToken: string) => void
}) {
  const user = useCurrentUser()
  const isAdmin = user.role === 'admin'
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const client = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const { setOpenMobile } = useSidebar()
  const services = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => api.services(),
  })
  const notes = useQuery({
    queryKey: ['posts', 'all'],
    queryFn: () => api.posts(),
  })
  const storage = useQuery({
    queryKey: ['storage-settings'],
    queryFn: api.storageSettings,
  })
  const inPosts = location.pathname.startsWith('/posts')
  const inWorkbench = location.pathname.startsWith('/workbench')
  const title = titleFor(location.pathname)
  const favorite = new URLSearchParams(location.search).get('favorite') === '1'

  useEffect(() => {
    document.title = `${title} · Service Vault`
    setOpenMobile(false)
    document.getElementById('workspace-main')?.scrollTo(0, 0)
  }, [location.pathname, location.search, setOpenMobile, title])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((value) => !value)
      }
      if (
        event.key === '?' &&
        !(event.target as HTMLElement)?.closest(
          'input, textarea, [contenteditable="true"]',
        )
      )
        setHelpOpen(true)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const logout = async () => {
    setLoggingOut(true)
    try {
      const result = await api.logout()
      setCSRF(result.csrfToken)
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth-status',
      })
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith('sv-note-draft:')) sessionStorage.removeItem(key)
      onLoggedOut(result.csrfToken)
      navigate('/')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '退出失败')
    } finally {
      setLoggingOut(false)
    }
  }

  const nav = (
    to: string,
    label: string,
    Icon: typeof Boxes,
    active: boolean,
    count?: number,
  ) => (
    <SidebarMenuItem key={to}>
      <SidebarMenuButton asChild isActive={active} tooltip={label}>
        <NavLink to={to}>
          <Icon />
          <span>{label}</span>
        </NavLink>
      </SidebarMenuButton>
      {count !== undefined && <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )

  return (
    <>
      <a href="#workspace-main" className="skip-link">
        跳至主内容
      </a>
      <Sidebar collapsible="icon" className="vault-sidebar">
        <SidebarHeader className="sidebar-brand">
          <Link to="/" className="flex items-center gap-3 overflow-hidden">
            <Logo className="size-9 shrink-0" />
            <span className="flex flex-col gap-0.5 whitespace-nowrap group-data-[collapsible=icon]:hidden">
              <span className="text-base font-bold tracking-tight">
                Service Vault
              </span>
              <span className="text-[11px] font-medium tracking-[.12em] text-muted-foreground">
                你的私人工作空间
              </span>
            </span>
          </Link>
        </SidebarHeader>
        <SidebarContent className="gap-5 px-2 pt-5">
          <div className="workspace-selector group-data-[collapsible=icon]:hidden">
            <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <Boxes className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">我的资料库</p>
              <p className="truncate text-xs text-muted-foreground">
                服务与知识，在一处整理
              </p>
            </div>
            <ShieldCheck className="size-4 text-success" />
          </div>
          <SidebarGroup className="p-0">
            <SidebarGroupLabel>工作空间</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {nav(
                  '/',
                  '全部服务',
                  Boxes,
                  location.pathname === '/' && !favorite,
                  services.data?.services.length,
                )}
                {nav(
                  '/?favorite=1',
                  '我的收藏',
                  Star,
                  location.pathname === '/' && favorite,
                  services.data?.services.filter((s) => s.favorite).length,
                )}
                {nav(
                  '/posts',
                  '笔记空间',
                  NotebookPen,
                  inPosts,
                  notes.data?.posts.length,
                )}
                {nav(
                  '/accounts',
                  '账号与密码',
                  KeyRound,
                  location.pathname.startsWith('/accounts'),
                )}
                {nav(
                  '/projects',
                  '项目管理',
                  Folder,
                  location.pathname.startsWith('/projects'),
                )}
                {isAdmin && nav('/workbench', 'Codex 工作台', Bot, inWorkbench)}
                {isAdmin &&
                  nav(
                    '/providers',
                    '模型供应商',
                    Plug,
                    location.pathname.startsWith('/providers'),
                  )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {!!services.data?.categories.length && (
            <SidebarGroup className="p-0 group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>服务分类</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-1">
                  {services.data.categories
                    .slice(0, 6)
                    .map((category) =>
                      nav(
                        `/?category=${encodeURIComponent(category)}`,
                        category,
                        Folder,
                        location.pathname === '/' &&
                          new URLSearchParams(location.search).get(
                            'category',
                          ) === category,
                      ),
                    )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
          <SidebarGroup className="p-0">
            <SidebarGroupLabel>偏好与设置</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {isAdmin &&
                  nav(
                    '/users',
                    '用户管理',
                    Users,
                    location.pathname.startsWith('/users'),
                  )}
                {nav(
                  '/settings',
                  '工作空间设置',
                  Settings2,
                  location.pathname.startsWith('/settings') ||
                    location.pathname.startsWith('/security'),
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="gap-3 p-3">
          {isAdmin && (
            <div className="sidebar-tip group-data-[collapsible=icon]:hidden">
              <Cloud className="mb-2 size-5 text-primary" />
              <p className="text-sm font-semibold">
                {storage.data?.configured ? 'R2 图床已连接' : '让笔记更有画面'}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {storage.data?.configured
                  ? '选择、粘贴或拖入图片，直接插入笔记。'
                  : '连接 Cloudflare R2，随时上传图片到笔记。'}
              </p>
              <Button
                size="sm"
                variant="outline"
                asChild
                className="mt-3 w-full"
              >
                <Link to="/settings?tab=storage">
                  {storage.data?.configured ? '管理图片存储' : '配置图片存储'}
                  <ChevronRight data-icon="inline-end" />
                </Link>
              </Button>
            </div>
          )}
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="使用指南"
                onClick={() => setHelpOpen(true)}
              >
                <CircleHelp />
                <span>使用指南</span>
                <span className="ml-auto text-xs text-muted-foreground">?</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="flex items-center gap-2 px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
            <span className="size-1.5 rounded-full bg-success" />
            {user.username} · {isAdmin ? '管理员' : '成员'}
          </div>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="workspace-inset">
        <header className="workspace-header">
          <SidebarTrigger aria-label="切换导航侧栏" className="size-9" />
          <Separator orientation="vertical" className="mx-1 h-5" />
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <Link to="/" className="hidden text-muted-foreground sm:block">
              工作空间
            </Link>
            <ChevronRight className="hidden size-3 text-muted-foreground sm:block" />
            <span className="truncate font-medium">{title}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setPaletteOpen(true)}
              className="hidden w-56 justify-start md:inline-flex"
            >
              <Search data-icon="inline-start" />
              <span className="text-muted-foreground">搜索与快速跳转</span>
              <Kbd className="ml-auto">⌘ K</Kbd>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="搜索与快速跳转"
              onClick={() => setPaletteOpen(true)}
              className="md:hidden"
            >
              <Search />
            </Button>
            <ThemeSwitch />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="账户菜单"
                  className="rounded-full"
                >
                  <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {user.displayName.slice(0, 2).toUpperCase()}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  {user.displayName}
                  <p className="mt-1 text-xs font-normal text-muted-foreground">
                    {user.username} · {isAdmin ? '管理员' : '成员'}
                  </p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => navigate('/settings')}>
                    <Settings2 />
                    工作空间设置
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHelpOpen(true)}>
                    <BookOpen />
                    使用指南
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    disabled={loggingOut}
                    onSelect={() => void logout()}
                  >
                    <LogOut />
                    安全退出
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main
          id="workspace-main"
          tabIndex={-1}
          className={cn(
            'workspace-main',
            (inPosts || inWorkbench) && 'notes-main',
          )}
        >
          <Outlet />
        </main>
      </SidebarInset>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Command className="size-5 text-primary" />
              把工作空间用得更顺手
            </DialogTitle>
            <DialogDescription>
              常用操作和快捷键，随时按 ? 打开。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            {[
              {
                icon: Boxes,
                title: '整理服务与凭据',
                text: '用分类、标签和收藏整理服务。点击卡片或表格名称，在抽屉中快速查看。',
              },
              {
                icon: NotebookPen,
                title: '记录知识与想法',
                text: '支持 Markdown、代码高亮、表格、任务列表、公式和流程图。自动保存，也能导入导出 .md 文件。',
              },
              {
                icon: Cloud,
                title: '插入图片',
                text: '在设置中连接 R2 图床，然后选择、粘贴或拖入图片。图片会自动转成 Markdown 链接。',
              },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {text}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <Separator />
          <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
            <span>
              全局搜索 <Kbd>⌘ / Ctrl K</Kbd>
            </span>
            <span>
              保存笔记 <Kbd>⌘ / Ctrl S</Kbd>
            </span>
            <span>
              切换侧栏 <Kbd>⌘ / Ctrl \</Kbd>
            </span>
            <span>
              使用指南 <Kbd>?</Kbd>
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
