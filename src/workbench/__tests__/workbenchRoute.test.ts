import {
  WORKBENCH_STATUS_PATH,
  isWorkbenchEnabledPayload,
  isWorkbenchRoute,
  probeWorkbenchEnabled,
} from '../workbenchRoute';

describe('isWorkbenchRoute', () => {
  test('matches /workbench, trailing slash, query params, and legacy ?workbench=1', () => {
    expect(isWorkbenchRoute({ pathname: '/workbench', search: '' })).toBe(true);
    expect(isWorkbenchRoute({ pathname: '/workbench/', search: '' })).toBe(true);
    expect(isWorkbenchRoute({ pathname: '/workbench', search: '?tab=qa' })).toBe(true);
    expect(isWorkbenchRoute({ pathname: '/', search: '?workbench=1' })).toBe(true);
  });

  test('does not match game routes or prefixed paths', () => {
    expect(isWorkbenchRoute({ pathname: '/', search: '' })).toBe(false);
    expect(isWorkbenchRoute({ pathname: '/', search: '?room=ABCD' })).toBe(false);
    expect(isWorkbenchRoute({ pathname: '/workbench-extra', search: '' })).toBe(false);
  });
});

describe('isWorkbenchEnabledPayload', () => {
  test('returns true only when ok and enabled are strictly true', () => {
    expect(isWorkbenchEnabledPayload({ ok: true, enabled: true })).toBe(true);
    expect(isWorkbenchEnabledPayload({ ok: true, enabled: true, rebuilding: false })).toBe(true);
    expect(isWorkbenchEnabledPayload({ ok: true, enabled: false })).toBe(false);
    expect(isWorkbenchEnabledPayload({ ok: false, enabled: true })).toBe(false);
    expect(isWorkbenchEnabledPayload({ ok: true, enabled: 'true' })).toBe(false);
    expect(isWorkbenchEnabledPayload(null)).toBe(false);
    expect(isWorkbenchEnabledPayload('ok')).toBe(false);
  });
});

describe('probeWorkbenchEnabled', () => {
  function mockRes(opts: {
    ok: boolean;
    contentType?: string | null;
    body?: unknown;
    jsonError?: boolean;
  }): Response {
    const headers = new Headers();
    if (opts.contentType !== null && opts.contentType !== undefined) {
      headers.set('content-type', opts.contentType);
    }
    return {
      ok: opts.ok,
      headers,
      json: async () => {
        if (opts.jsonError) throw new SyntaxError('Unexpected token <');
        return opts.body;
      },
    } as Response;
  }

  test('calls status endpoint with no-store and returns true for enabled JSON', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return mockRes({
        ok: true,
        contentType: 'application/json; charset=utf-8',
        body: { ok: true, enabled: true, rebuilding: false },
      });
    }) as typeof fetch;

    const controller = new AbortController();
    await expect(probeWorkbenchEnabled(fakeFetch, controller.signal)).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(WORKBENCH_STATUS_PATH);
    expect(calls[0].init?.method).toBe('GET');
    expect(calls[0].init?.cache).toBe('no-store');
    expect(calls[0].init?.signal).toBe(controller.signal);
  });

  test('returns false for disabled JSON, HTML SPA fallback, HTTP errors, invalid JSON, network errors, and missing fetch', async () => {
    const disabledFetch = (async () =>
      mockRes({
        ok: true,
        contentType: 'application/json',
        body: { ok: true, enabled: false },
      })) as typeof fetch;
    await expect(probeWorkbenchEnabled(disabledFetch)).resolves.toBe(false);

    const htmlFetch = (async () =>
      mockRes({
        ok: true,
        contentType: 'text/html; charset=utf-8',
        body: { ok: true, enabled: true },
      })) as typeof fetch;
    await expect(probeWorkbenchEnabled(htmlFetch)).resolves.toBe(false);

    const err404Fetch = (async () =>
      mockRes({
        ok: false,
        contentType: 'application/json',
        body: { ok: false, enabled: true },
      })) as typeof fetch;
    await expect(probeWorkbenchEnabled(err404Fetch)).resolves.toBe(false);

    const badJsonFetch = (async () =>
      mockRes({
        ok: true,
        contentType: 'application/json',
        jsonError: true,
      })) as typeof fetch;
    await expect(probeWorkbenchEnabled(badJsonFetch)).resolves.toBe(false);

    const networkErrFetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await expect(probeWorkbenchEnabled(networkErrFetch)).resolves.toBe(false);

    await expect(probeWorkbenchEnabled(undefined)).resolves.toBe(false);
  });
});
