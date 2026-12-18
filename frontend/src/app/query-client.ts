/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates a nonpersistent server-state cache; credential commands never enter mutation state.
 */
import { QueryClient } from '@tanstack/react-query';
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { retry: false, gcTime: 0 },
    },
  });
}
