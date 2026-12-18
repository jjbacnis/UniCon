/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Keeps transport failures safe and distinct from credential mutation uncertainty.
 */
export type FailureKind = 'http' | 'network' | 'protocol' | 'cancelled' | 'coordination' | 'stale';
export class ApiError extends Error {
  constructor(
    public readonly kind: FailureKind,
    public readonly code: string,
    public readonly status = 0,
    public readonly retryAt: number | undefined = undefined,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}
export function safeFailure(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError('protocol', 'UNEXPECTED_RESPONSE');
}
export const coordinationFailure = (code: string) => new ApiError('coordination', code);
export const staleFailure = () => new ApiError('stale', 'STALE_AUTH_RESULT');
