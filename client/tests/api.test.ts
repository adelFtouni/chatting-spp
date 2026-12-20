import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setSessionLostHandler } from '../src/api/client';
import { failure, json } from './fixtures';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'csrf_token=token-1';
});

describe('api', () => {
  it('refreshes an expired session once and repeats the request', async () => {
    let renewed = false;
    fetchMock.mockImplementation((url) => {
      if (url === '/api/auth/refresh') {
        renewed = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(renewed ? json([1, 2]) : failure(401, 'UNAUTHORIZED'));
    });

    // Both fail at the same time, but a refresh token must only be used once.
    const results = await Promise.all([api('/conversations'), api('/calls')]);

    expect(results).toEqual([
      [1, 2],
      [1, 2],
    ]);
    expect(calls().filter((call) => call === 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('reports a lost session when the refresh is refused', async () => {
    const onLost = vi.fn();
    setSessionLostHandler(onLost);
    fetchMock.mockImplementation(() => Promise.resolve(failure(401, 'UNAUTHORIZED')));

    await expect(api('/conversations')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(onLost).toHaveBeenCalledOnce();
    expect(calls()).toEqual(['GET /api/conversations', 'POST /api/auth/refresh']);
  });

  it('keeps the session when the refresh fails for another reason', async () => {
    const onLost = vi.fn();
    setSessionLostHandler(onLost);
    fetchMock.mockImplementation((url) =>
      url === '/api/auth/refresh'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(failure(401, 'UNAUTHORIZED')),
    );

    await expect(api('/conversations')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(onLost).not.toHaveBeenCalled();
  });

  it('does not refresh after a wrong password', async () => {
    fetchMock.mockResolvedValue(failure(401, 'INVALID_CREDENTIALS', 'Wrong email or password'));
    const attempt = api('/auth/login', { method: 'POST', body: {} });
    await expect(attempt).rejects.toThrow('Wrong email or password');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('sends the CSRF token with changes, and fetches one when it is missing', async () => {
    document.cookie = 'csrf_token=; max-age=0';
    fetchMock.mockImplementation((url) => {
      if (url === '/api/health') document.cookie = 'csrf_token=token-2';
      return Promise.resolve(new Response(null, { status: 204 }));
    });

    await api('/auth/logout', { method: 'POST' });

    expect(calls()).toEqual(['GET /api/health', 'POST /api/auth/logout']);
    expect(fetchMock.mock.lastCall?.[1]?.headers).toMatchObject({ 'X-CSRF-Token': 'token-2' });
  });

  it('turns an unreadable error page into a clear message', async () => {
    fetchMock.mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 }));
    await expect(api('/calls')).rejects.toEqual(
      new ApiError(502, 'SERVICE_UNAVAILABLE', 'The server is not responding. Please try again.'),
    );
  });
});
