import { describe, expect, it } from 'vitest';
import { ApiFailure, errorView } from './errors.ts';

describe('errorView', () => {
  it('offline, maintenance and shared-code errors each get their own screen text', () => {
    expect(errorView(new ApiFailure(0, 'NETWORK'))).toEqual({ title: 'uiOfflineTitle', body: 'uiOfflineBody' });
    expect(errorView(new ApiFailure(503, 'INTERNAL')).title).toBe('uiMaintenanceTitle');
    expect(errorView(new ApiFailure(503, 'NOT_CONFIGURED')).title).toBe('uiMaintenanceTitle');
    expect(errorView(new ApiFailure(403, 'BANNED'))).toEqual({ title: 'uiErrorTitle', body: 'errBanned' });
    expect(errorView(new TypeError('boom'))).toEqual({ title: 'uiErrorTitle', body: 'errInternal' });
  });
});
