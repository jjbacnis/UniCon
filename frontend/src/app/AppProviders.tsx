/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies one production auth runtime and nonpersistent Query cache without wiring FE-04 screens.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from './query-client';
import { apiBase, createTransport } from '../api/transport';
import { AuthRuntime } from '../features/auth/runtime/auth-runtime';
const RuntimeContext = createContext<AuthRuntime | undefined>(undefined);
export function useAuthRuntime() {
  const runtime = useContext(RuntimeContext);
  if (!runtime) throw new Error('Auth Runtime provider is required.');
  return runtime;
}
export function useAuthSnapshot() {
  const runtime = useAuthRuntime();
  return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
}
export function AppProviders({
  children,
  runtime: supplied,
}: {
  children: ReactNode;
  runtime?: AuthRuntime;
}) {
  const [runtime] = useState(
    () =>
      supplied ??
      new AuthRuntime(createTransport(apiBase(import.meta.env.VITE_API_URL)), createQueryClient()),
  );
  const disposal = useRef<number>();
  useEffect(() => {
    window.clearTimeout(disposal.current);
    void runtime.bootstrap().catch(() => {});
    // StrictMode cleanup is transient; actual unmount releases the application-owned runtime.
    return () => {
      disposal.current = window.setTimeout(() => runtime.dispose(), 0);
    };
  }, [runtime]);
  return (
    <RuntimeContext.Provider value={runtime}>
      <QueryClientProvider client={runtime.queries}>{children}</QueryClientProvider>
    </RuntimeContext.Provider>
  );
}
