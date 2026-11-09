import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark' | 'system'

type ThemeContextValue = {
  theme: Theme
  resolved: 'light' | 'dark'
  setTheme: (theme: Theme) => void
}

const STORAGE_KEY = 'vault-theme'
const ThemeContext = createContext<ThemeContextValue | null>(null)

function readStoredTheme(): Theme {
  try { const stored = localStorage.getItem(STORAGE_KEY); if (stored === 'light' || stored === 'dark' || stored === 'system') return stored } catch { /* Use the system theme when storage is unavailable. */ }
  return 'system'
}

function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return theme
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => readStoredTheme())
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolveTheme(readStoredTheme()))

  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(theme)
      setResolved(next)
      document.documentElement.classList.toggle('dark', next === 'dark')
      document.documentElement.style.colorScheme = next
      const meta = document.querySelector('meta[name="theme-color"]:not([media])') as HTMLMetaElement | null
      if (meta) meta.content = next === 'dark' ? '#1c1e22' : '#ffffff'
    }
    apply()
    try { localStorage.setItem(STORAGE_KEY, theme) } catch { /* Theme switching still works without persistence. */ }
    if (theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  const value = useMemo(() => ({
    theme,
    resolved,
    setTheme: setThemeState,
  }), [theme, resolved])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider')
  return ctx
}
