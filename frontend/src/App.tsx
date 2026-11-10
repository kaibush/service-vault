import { useEffect } from 'react'
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LoaderCircle } from 'lucide-react'
import { api, setCSRF } from '@/lib/api'
import { syncVisoraUser } from '@/lib/visora'
import type { AuthStatus } from '@/types'
import { AdminLayout } from '@/components/admin-layout'
import { AuthPage } from '@/pages/auth-page'
import { DashboardPage } from '@/pages/dashboard-page'
import { ServiceFormPage } from '@/pages/service-form-page'
import { ServiceDetailPage } from '@/pages/service-detail-page'
import { NotesWorkspace } from '@/pages/notes-workspace'
import { SettingsPage } from '@/pages/settings-page'
import { AccountsPage } from '@/pages/accounts-page'
import { ProjectsPage } from '@/pages/projects-page'
import { ProvidersPage } from '@/pages/providers-page'
import { WorkbenchPage } from '@/pages/workbench-page'
import { UsersPage } from '@/pages/users-page'
import { CurrentUserContext } from '@/context/current-user'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false },
  },
})

export default function App() {
  const client = useQueryClient()
  const status = useQuery({
    queryKey: ['auth-status'],
    queryFn: api.status,
    staleTime: 0,
    refetchInterval: 60_000,
  })

  useEffect(() => {
    if (status.data?.csrfToken) setCSRF(status.data.csrfToken)
  }, [status.data])

  useEffect(() => {
    if (status.isLoading || !status.data) return
    if (status.data.authenticated && !status.data.setupRequired) {
      syncVisoraUser({
        id: String(status.data.user?.id),
        name: status.data.user?.role === 'admin' ? '管理员' : '成员',
      })
      return
    }
    syncVisoraUser(null)
  }, [status.isLoading, status.data])

  useEffect(() => {
    const expired = () =>
      client.invalidateQueries({ queryKey: ['auth-status'] })
    window.addEventListener('vault:unauthorized', expired)
    return () => window.removeEventListener('vault:unauthorized', expired)
  }, [client])

  if (status.isLoading) {
    return (
      <div className="grid min-h-svh place-items-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <LoaderCircle className="size-8 animate-spin text-primary" />
          <p className="text-sm tracking-wide">正在打开 Service Vault…</p>
        </div>
      </div>
    )
  }
  if (status.isError || !status.data) {
    return (
      <div className="grid min-h-svh place-items-center p-6 text-center">
        <div>
          <h1 className="text-xl font-semibold">无法连接 Service Vault</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            请检查服务日志和 /api/healthz。
          </p>
          <button
            type="button"
            onClick={() => status.refetch()}
            className="mt-4 rounded-lg border bg-card px-4 py-2 text-sm"
          >
            重新连接
          </button>
        </div>
      </div>
    )
  }

  const updateAuth = (next: AuthStatus) =>
    client.setQueryData(['auth-status'], next)
  if (
    status.data.setupRequired ||
    !status.data.authenticated ||
    !status.data.user
  ) {
    return (
      <AuthPage
        status={status.data}
        onAuthenticated={(csrfToken, user) => {
          setCSRF(csrfToken)
          client.removeQueries({
            predicate: (query) => query.queryKey[0] !== 'auth-status',
          })
          updateAuth({
            ...status.data!,
            setupRequired: false,
            authenticated: true,
            csrfToken,
            user,
          })
        }}
      />
    )
  }

  return (
    <CurrentUserContext.Provider value={status.data.user}>
      <BrowserRouter>
        <Routes>
          <Route
            element={
              <AdminLayout
                onLoggedOut={(csrfToken) =>
                  updateAuth({
                    ...status.data!,
                    authenticated: false,
                    serviceCount: 0,
                    csrfToken,
                    user: null,
                  })
                }
              />
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="services/new" element={<ServiceFormPage />} />
            <Route path="services/:id" element={<ServiceDetailPage />} />
            <Route path="services/:id/edit" element={<ServiceFormPage />} />
            <Route path="posts/*" element={<NotesWorkspace />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route
              path="providers"
              element={
                status.data.user.role === 'admin' ? (
                  <ProvidersPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="workbench"
              element={
                status.data.user.role === 'admin' ? (
                  <WorkbenchPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="users"
              element={
                status.data.user.role === 'admin' ? (
                  <UsersPage />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="security"
              element={<Navigate to="/settings?tab=security" replace />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </CurrentUserContext.Provider>
  )
}
