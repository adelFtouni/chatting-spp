import type { ApiErrorBody } from '@chat/shared';
import { Router } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { validated } from '../src/middleware/validate';
import { ConflictError } from '../src/utils/AppError';
import { buildApp, CLIENT_ORIGIN } from './helpers';

function testRouter(): Router {
  const router = Router();
  router.get('/conflict', () => {
    throw new ConflictError('Already taken');
  });
  router.get('/crash', async () => {
    await Promise.resolve();
    throw new Error('connection string leaked');
  });
  router.post(
    '/items/:id',
    validated(
      {
        params: z.object({ id: z.coerce.number() }),
        query: z.object({ limit: z.coerce.number().default(20) }),
        body: z.object({ name: z.string().min(2) }),
      },
      (input, _req, res) => {
        res.json(input);
      },
    ),
  );
  return router;
}

const app = buildApp({ apiRouter: testRouter() });
const post = (path: string) =>
  request(app).post(path).set('Cookie', 'csrf_token=abc').set('X-CSRF-Token', 'abc');
const errorOf = (res: request.Response) => (res.body as ApiErrorBody).error;

describe('health', () => {
  it('returns 503 while the database is disconnected', async () => {
    const res = await request(buildApp()).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'disconnected' });
  });
});

describe('error responses', () => {
  it('returns JSON with a request id for unknown routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    expect(errorOf(res).requestId).toBe(res.headers['x-request-id']);
  });

  it('ignores a request id supplied by the client', async () => {
    const res = await request(app).get('/api/nope').set('X-Request-Id', 'forged');
    expect(errorOf(res).requestId).not.toBe('forged');
  });

  it('passes application errors through', async () => {
    const res = await request(app).get('/api/conflict');
    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({ code: 'CONFLICT', message: 'Already taken' });
  });

  it('hides the details of unexpected async errors', async () => {
    const res = await request(app).get('/api/crash');
    expect(res.status).toBe(500);
    expect(errorOf(res).code).toBe('INTERNAL_ERROR');
    expect(res.text).not.toContain('leaked');
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await post('/api/items/1').set('Content-Type', 'application/json').send('{"name":');
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('BAD_REQUEST');
  });

  it('returns 413 for oversized bodies', async () => {
    const res = await post('/api/items/1').send({ name: 'x'.repeat(101 * 1024) });
    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('validation', () => {
  it('gives handlers parsed input', async () => {
    const res = await post('/api/items/7').send({ name: 'ok', extra: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ params: { id: 7 }, query: { limit: 20 }, body: { name: 'ok' } });
  });

  it('reports every invalid field at once', async () => {
    const res = await post('/api/items/abc?limit=x').send({ name: 'a' });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    expect(errorOf(res).details?.map((d) => d.path)).toEqual([
      'params.id',
      'query.limit',
      'body.name',
    ]);
  });
});

describe('CSRF protection', () => {
  const send = (headers: Record<string, string>) =>
    request(app).post('/api/items/1').set(headers).send({ name: 'ok' });

  it('gives every visitor a token that scripts can read', async () => {
    const res = await request(app).get('/api/conflict');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/csrf_token=[\w-]{43};/);
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).not.toContain('HttpOnly');
  });

  it.each([
    ['no token', {}],
    ['only the cookie', { Cookie: 'csrf_token=abc' }],
    ['only the header', { 'X-CSRF-Token': 'abc' }],
    ['tokens that differ', { Cookie: 'csrf_token=abc', 'X-CSRF-Token': 'abd' }],
    [
      'a foreign origin',
      { Cookie: 'csrf_token=abc', 'X-CSRF-Token': 'abc', Origin: 'https://evil.example' },
    ],
  ])('refuses a change with %s', async (_name, headers) => {
    const res = await send(headers);
    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
  });

  it('accepts matching tokens from an allowed origin', async () => {
    const headers = { Cookie: 'csrf_token=abc', 'X-CSRF-Token': 'abc', Origin: CLIENT_ORIGIN };
    expect((await send(headers)).status).toBe(200);
  });
});

describe('request hardening', () => {
  it.each([{ name: { $ne: null } }, { 'a.b': 1 }, { list: [{ deep: { $gt: '' } }] }])(
    'rejects operator keys in %j',
    async (body) => {
      const res = await post('/api/items/1').send(body);
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('BAD_REQUEST');
    },
  );

  it('allows only listed origins', async () => {
    const allowed = await request(app).get('/api/conflict').set('Origin', CLIENT_ORIGIN);
    expect(allowed.headers['access-control-allow-origin']).toBe(CLIENT_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const other = await request(app).get('/api/conflict').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/conflict');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rate limits by IP', async () => {
    const limited = buildApp({ env: { RATE_LIMIT_MAX: '2' }, apiRouter: testRouter() });
    await request(limited).get('/api/conflict');
    await request(limited).get('/api/conflict');
    const res = await request(limited).get('/api/conflict');
    expect(res.status).toBe(429);
    expect(errorOf(res).code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
  });
});
