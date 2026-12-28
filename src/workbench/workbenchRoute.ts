/**
 * Pure route detector for Studio Asset Pipeline v4 Workbench.
 * Supports `/workbench`, `/workbench/`, and legacy `/?workbench=1`.
 */
export function isWorkbenchRoute(loc: { pathname: string; search: string }): boolean {
  if (new URLSearchParams(loc.search).get('workbench') === '1') return true;
  const normalized = loc.pathname.replace(/\/+$/, '');
  return normalized === '/workbench';
}
