import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';
import { validEnv } from './helpers';

describe('parseEnv', () => {
  it('applies defaults and converts types', () => {
    const env = parseEnv({ ...validEnv, PORT: '5001' });
    expect(env.PORT).toBe(5001);
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it('splits the origin allow-list', () => {
    const env = parseEnv({
      ...validEnv,
      CLIENT_ORIGINS: 'http://localhost:5173, https://a.example',
    });
    expect(env.CLIENT_ORIGINS).toEqual(['http://localhost:5173', 'https://a.example']);
  });

  it.each(['*', 'http://localhost:5173/', 'https://a.example/app', 'ftp://a.example', ''])(
    'rejects %j as an origin',
    (value) => {
      expect(() => parseEnv({ ...validEnv, CLIENT_ORIGINS: value })).toThrow('CLIENT_ORIGINS');
    },
  );

  it('uses the address Render gives when no origin is set', () => {
    const env = parseEnv({
      ...validEnv,
      CLIENT_ORIGINS: undefined,
      RENDER_EXTERNAL_URL: 'https://chat.onrender.com',
    });
    expect(env.CLIENT_ORIGINS).toEqual(['https://chat.onrender.com']);
  });

  it('reports every problem without printing values', () => {
    const run = () => parseEnv({ MONGODB_URI: 'postgres://user:hunter2@db', PORT: 'abc' });
    expect(run).toThrow(/PORT[\s\S]*MONGODB_URI[\s\S]*CLIENT_ORIGINS/);
    expect(run).not.toThrow('hunter2');
  });

  it.each([
    ['JWT_ACCESS_SECRET', { JWT_ACCESS_SECRET: 'short' }],
    ['JWT_EMAIL_SECRET', { JWT_EMAIL_SECRET: validEnv.JWT_ACCESS_SECRET }],
    ['BCRYPT_COST', { NODE_ENV: 'production' }],
    ['BREVO_API_KEY', { SMTP_URL: '' }],
    ['TURN_URLS', { TURN_URLS: 'turn:turn.example.com' }],
  ])('refuses an unsafe %s', (name, change) => {
    expect(() => parseEnv({ ...validEnv, ...change })).toThrow(name);
  });
});
