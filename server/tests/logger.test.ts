import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/config/logger';
import { redactUrl } from '../src/middleware/requestLogger';

describe('createLogger', () => {
  it('redacts credentials', () => {
    let output = '';
    const logger = createLogger(
      { NODE_ENV: 'production', LOG_LEVEL: 'info' },
      { write: (line: string) => void (output += line) },
    );
    logger.info({
      req: {
        headers: { cookie: 'access=SECRET', authorization: 'SECRET', 'x-csrf-token': 'SECRET' },
      },
      res: { headers: { 'set-cookie': 'SECRET' } },
      body: { password: 'SECRET', newPassword: 'SECRET', username: 'alice' },
      passwordHash: 'SECRET',
    });
    expect(output).not.toContain('SECRET');
    expect(output).toContain('alice');
  });
});

describe('redactUrl', () => {
  it('hides one-time tokens but keeps the route', () => {
    expect(redactUrl('/api/auth/verify-email/abc.def?x=1')).toBe(
      '/api/auth/verify-email/[redacted]?x=1',
    );
    expect(redactUrl('/api/auth/reset-password/abc')).toBe('/api/auth/reset-password/[redacted]');
    expect(redactUrl('/api/conversations/1')).toBe('/api/conversations/1');
  });
});
