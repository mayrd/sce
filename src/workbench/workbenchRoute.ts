export const WORKBENCH_ROUTE_PATH = '/workbench';
export const WORKBENCH_STATUS_PATH = '/api/workbench/status';

/**
 * Pure route detector for Studio Asset Pipeline v4 Workbench.
 * Supports `/workbench`, `/workbench/`, and legacy `/?workbench=1`.
 */
export function isWorkbenchRoute(loc: { pathname: string; search: string }): boolean {
  if (new URLSearchParams(loc.search).get('workbench') === '1') return true;
  const normalized = loc.pathname.replace(/\/+$/, '');
  return normalized === WORKBENCH_ROUTE_PATH;
}

export function isWorkbenchEnabledPayload(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return record.ok === true && record.enabled === true;
}

export async function probeWorkbenchEnabled(
  fetchImpl: typeof fetch | undefined = typeof globalThis.fetch === 'function'
    ? globalThis.fetch
    : undefined,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!fetchImpl) return false;
  try {
    const res = await fetchImpl(WORKBENCH_STATUS_PATH, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    if (!res.ok) return false;
    const contentType = res.headers?.get?.('content-type');
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return false;
    }
    const data: unknown = await res.json();
    return isWorkbenchEnabledPayload(data);
  } catch {
    return false;
  }
}
