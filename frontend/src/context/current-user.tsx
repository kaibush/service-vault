import { createContext, useContext } from 'react'
import type { User } from '@/types'

export const CurrentUserContext = createContext<User | null>(null)
export function useCurrentUser() {
  const user = useContext(CurrentUserContext)
  if (!user) throw new Error('登录用户信息不可用')
  return user
}
