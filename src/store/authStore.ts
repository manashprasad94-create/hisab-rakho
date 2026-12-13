import { create } from 'zustand'
import type { User } from '@supabase/supabase-js'
import type { Profile } from '../types/database'

type AuthState = {
  user: User | null
  profile: Profile | null
  loading: boolean
  suspendedPopupOpen: boolean
  suspendedPopupReason: string | null
  setUser: (user: User | null) => void
  setProfile: (profile: Profile | null) => void
  setLoading: (loading: boolean) => void
  openSuspendedPopup: (reason?: string | null) => void
  closeSuspendedPopup: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  profile: null,
  loading: true,
  suspendedPopupOpen: false,
  suspendedPopupReason: null,
  setUser: (user) => set({ user }),
  setProfile: (profile) => set({ profile }),
  setLoading: (loading) => set({ loading }),
  openSuspendedPopup: (reason) =>
    set((state) => ({
      suspendedPopupOpen: true,
      suspendedPopupReason: reason ?? state.profile?.suspended_reason ?? null,
    })),
  closeSuspendedPopup: () => set({ suspendedPopupOpen: false }),
}))
