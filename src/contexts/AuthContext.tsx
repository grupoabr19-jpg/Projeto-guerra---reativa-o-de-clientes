import React, { createContext, useContext, useEffect, useState, useRef } from 'react'
import pb from '@/lib/pocketbase/client'
import { sendPresenceHeartbeat } from '@/services/api'
import type { User, UserRole } from '@/types'

interface AuthContextType {
  user: User | null
  token: string | null
  isLoading: boolean
  login: (email: string, pass: string) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
  hasRole: (roles: UserRole | UserRole[]) => boolean
  hasRegiaoAccess: (regiao?: string) => boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(pb.authStore.token)
  const [isLoading, setIsLoading] = useState(true)
  const heartbeatTimerRef = useRef<number | null>(null)

  useEffect(() => {
    let disposed = false

    // Atualiza o perfil persistido no navegador antes de liberar o app.
    const unsub = pb.authStore.onChange((newToken, model) => {
      setToken(newToken)
      setUser(model as unknown as User)
    })

    const restoreSession = async () => {
      const savedToken = pb.authStore.token
      const savedRecord = pb.authStore.record

      if (!pb.authStore.isValid || !savedToken || !savedRecord?.id) {
        if (!disposed) {
          setUser(null)
          setToken(null)
          setIsLoading(false)
        }
        return
      }

      try {
        const freshUser = await pb.collection('users').getOne<User>(savedRecord.id)
        if (disposed) return

        pb.authStore.save(savedToken, freshUser as any)
        setUser(freshUser)
        setToken(savedToken)
      } catch (error) {
        if (disposed) return

        const status = Number((error as { status?: number })?.status || 0)
        if (status === 401 || status === 403 || status === 404) {
          // Conta removida ou sem acesso: elimina a sessão antiga do navegador.
          pb.authStore.clear()
          setUser(null)
          setToken(null)
        } else {
          // Falha de rede temporária: mantém a sessão local para não bloquear o usuário.
          setUser(savedRecord as unknown as User)
          setToken(savedToken)
        }
      } finally {
        if (!disposed) setIsLoading(false)
      }
    }

    void restoreSession()

    return () => {
      disposed = true
      unsub()
    }
  }, [])

  // Heartbeat de presença automático a cada 60s enquanto autenticado
  useEffect(() => {
    if (!token || !user) {
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current)
        heartbeatTimerRef.current = null
      }
      return
    }

    // Disparo imediato no login
    sendPresenceHeartbeat().catch(() => {})

    // Disparo recorrente a cada 60 segundos
    heartbeatTimerRef.current = window.setInterval(() => {
      sendPresenceHeartbeat().catch(() => {})
    }, 60 * 1000)

    const onVisible = () => {
      if (document.visibilityState === 'visible' && pb.authStore.isValid) {
        sendPresenceHeartbeat().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current)
        heartbeatTimerRef.current = null
      }
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, user])

  const login = async (email: string, pass: string) => {
    const cleanEmail = email.trim()
    const authData = await pb.collection('users').authWithPassword(cleanEmail, pass)
    setUser(authData.record as unknown as User)
    setToken(authData.token)
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
    setToken(null)
  }

  const refreshUser = async () => {
    try {
      if (pb.authStore.isValid && pb.authStore.record?.id) {
        const fresh = await pb.collection('users').getOne<User>(pb.authStore.record.id)
        pb.authStore.save(pb.authStore.token, fresh as any)
        setUser(fresh)
      }
    } catch (e) {
      console.warn('Falha ao atualizar dados de autenticação:', e)
    }
  }

  const hasRole = (roles: UserRole | UserRole[]): boolean => {
    if (!user) return false
    const allowed = Array.isArray(roles) ? roles : [roles]
    return allowed.includes(user.role || 'operador')
  }

  const hasRegiaoAccess = (regiao?: string): boolean => {
    if (!user) return false
    if (user.role === 'admin') return true
    if (!regiao || regiao === 'Sem Região' || regiao === 'Sem Regiao') {
      return user.role === 'supervisor'
    }
    if (!user.regioes || user.regioes.length === 0) return true
    // Normalizar maiúsculas/minúsculas para evitar disparidades
    const upperReg = regiao.trim().toUpperCase()
    return user.regioes.some((r) => r.trim().toUpperCase() === upperReg)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        logout,
        refreshUser,
        hasRole,
        hasRegiaoAccess,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
