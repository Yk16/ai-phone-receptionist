"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiRequestError } from "@/lib/api";
import type { AuthUser, Business } from "@/lib/types";

export const authQueryKey = ["auth", "me"] as const;

interface LoginInput {
  email: string;
  password: string;
  businessId?: string;
}

interface RegisterInput {
  businessName: string;
  ownerName: string;
  email: string;
  password: string;
  timezone?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (input: LoginInput) => Promise<AuthUser>;
  register: (input: RegisterInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery<AuthUser | null>({
    queryKey: authQueryKey,
    queryFn: async () => {
      try {
        const response = await api.get<AuthUser>("/auth/me");
        return response.data;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  const login = useCallback(
    async (input: LoginInput) => {
      const response = await api.post<{ user: AuthUser }>("/auth/login", input);
      queryClient.setQueryData(authQueryKey, response.data.user);
      await queryClient.invalidateQueries({ queryKey: authQueryKey });
      return response.data.user;
    },
    [queryClient],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const response = await api.post<{
        user: AuthUser;
        business: Business;
      }>("/auth/register", input);
      queryClient.setQueryData(authQueryKey, response.data.user);
      await queryClient.invalidateQueries({ queryKey: authQueryKey });
      return response.data.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      queryClient.clear();
      queryClient.setQueryData(authQueryKey, null);
    }
  }, [queryClient]);

  const reload = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: authQueryKey });
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: meQuery.data ?? null,
      isLoading: meQuery.isLoading,
      isAuthenticated: Boolean(meQuery.data),
      login,
      register,
      logout,
      reload,
    }),
    [meQuery.data, meQuery.isLoading, login, register, logout, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
