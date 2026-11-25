import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axiosClient from '../api/axiosClient';
import type { IUser, LoginPayload, RegisterPayload, AuthResponse } from '../types';

interface AuthState {
  user: IUser | null;
  token: string | null; // Access Token
  refreshToken: string | null; // Refresh Token
  isAuthenticated: boolean;
  isLoading: boolean;
  setTokens: (accessToken: string, refreshToken: string) => void;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,

      setTokens: (accessToken: string, refreshToken: string) => {
        set({
          token: accessToken,
          refreshToken,
          isAuthenticated: true,
        });
      },

      login: async (payload: LoginPayload) => {
        set({ isLoading: true });
        try {
          const res = await axiosClient.post<AuthResponse>('/auth/login', payload);
          const { user } = res.data;
          const accessToken = res.data.accessToken || res.data.token;
          const refreshToken = res.data.refreshToken || null;

          set({
            token: accessToken,
            refreshToken,
            user: {
              _id: user.id || user._id,
              name: user.name,
              email: user.email,
              role: user.role,
              phoneNumber: user.phoneNumber,
            },
            isAuthenticated: true,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      register: async (payload: RegisterPayload) => {
        set({ isLoading: true });
        try {
          const res = await axiosClient.post<AuthResponse>('/auth/register', payload);
          const { user } = res.data;
          const accessToken = res.data.accessToken || res.data.token;
          const refreshToken = res.data.refreshToken || null;

          set({
            token: accessToken,
            refreshToken,
            user: {
              _id: user.id || user._id,
              name: user.name,
              email: user.email,
              role: user.role,
              phoneNumber: user.phoneNumber,
            },
            isAuthenticated: true,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      fetchMe: async () => {
        const { token } = get();
        if (!token) return;
        try {
          const res = await axiosClient.get<{ success: boolean; user: IUser }>('/auth/me');
          if (res.data.success && res.data.user) {
            set({
              user: res.data.user,
              isAuthenticated: true,
            });
          }
        } catch {
          await get().logout();
        }
      },

      logout: async () => {
        const { refreshToken } = get();
        try {
          if (refreshToken) {
            await axiosClient.post('/auth/logout', { refreshToken });
          }
        } catch {
          // Ignore network errors on logout
        } finally {
          set({
            user: null,
            token: null,
            refreshToken: null,
            isAuthenticated: false,
            isLoading: false,
          });
        }
      },
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        token: state.token,
        refreshToken: state.refreshToken,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
