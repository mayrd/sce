import { isWorkbenchRoute } from '../workbenchRoute';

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
