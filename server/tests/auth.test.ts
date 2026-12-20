import type { AccountUser, SessionInfo } from '@chat/shared';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import { SessionModel } from '../src/models/Session';
import { UserModel } from '../src/models/User';
import { errorOf, PASSWORD, useTestServer, type TestClient } from './harness';
import { validEnv } from './helpers';

const server = useTestServer();

const ALICE = {
  username: 'Alice',
  email: 'Alice@Example.com',
  displayName: 'Alice',
  password: PASSWORD,
};

async function register(client: TestClient, change: object = {}) {
  const res = await client.send('post', '/auth/register', { ...ALICE, ...change });
  if (res.status === 201) client.user = res.body as AccountUser;
  return res;
}

const refreshCookie = (client: TestClient) => client.cookies.get('refresh_token') ?? '';
const isSignedIn = async (client: TestClient) =>
  (await client.send('get', '/auth/me')).status === 200;

describe('register', () => {
  it('creates an unverified account, logs in, and emails a link', async () => {
    const client = server.guest();
    const res = await register(client);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      username: 'alice',
      email: 'alice@example.com',
      emailVerified: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|password/i);
    expect(await isSignedIn(client)).toBe(true);
    expect(server.state.mailer.sent[0]?.to).toBe('alice@example.com');
  });

  it('sends tokens only as HttpOnly, SameSite=Strict cookies', async () => {
    const res = await register(server.guest());
    const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
    const tokens = cookies.filter((cookie) => /^(access|refresh)_token=/.test(cookie));
    expect(tokens).toHaveLength(2);
    for (const cookie of tokens) {
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Strict');
    }
  });

  it('stores only hashes of the password and the refresh token', async () => {
    const client = server.guest();
    await register(client);
    const user = await UserModel.findOne().select('+passwordHash').lean();
    expect(user?.passwordHash).toMatch(/^\$2b\$/);
    const session = await SessionModel.findOne().lean();
    expect(session?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session?.tokenHash).not.toBe(refreshCookie(client));
  });

  it.each([
    ['a short password', { password: 'Abc123' }, 'body.password'],
    ['a password without a number', { password: 'Passwords' }, 'body.password'],
    ['a password without a letter', { password: '12345678' }, 'body.password'],
    ['a password bcrypt would cut off', { password: `a1${'x'.repeat(71)}` }, 'body.password'],
    ['a bad email', { email: 'nope' }, 'body.email'],
    ['a username with spaces', { username: 'al ice' }, 'body.username'],
  ])('rejects %s', async (_name, change, path) => {
    const res = await register(server.guest(), change);
    expect(res.status).toBe(400);
    expect(errorOf(res).details?.map((detail) => detail.path)).toContain(path);
  });

  it.each([
    ['email', { username: 'other' }],
    ['username', { email: 'other@example.com' }],
  ])('rejects a taken %s in any letter case', async (field, change) => {
    await register(server.guest());
    const res = await register(server.guest(), change);
    expect(res.status).toBe(409);
    expect(errorOf(res).details?.[0]?.path).toBe(`body.${field}`);
  });

  it('creates one account when the same form is sent twice at once', async () => {
    const results = await Promise.all([register(server.guest()), register(server.guest())]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
  });
});

describe('email verification', () => {
  it('verifies through the emailed link, which also works a second time', async () => {
    const client = server.guest();
    await register(client);
    expect((await client.send('get', '/conversations')).status).toBe(403);

    const token = server.state.mailer.lastToken('verify-email');
    expect((await server.guest().send('get', `/auth/verify-email/${token}`)).status).toBe(204);
    expect((await server.guest().send('get', `/auth/verify-email/${token}`)).status).toBe(204);
    expect((await client.send('get', '/auth/me')).body).toMatchObject({ emailVerified: true });
    expect((await client.send('get', '/conversations')).status).toBe(200);
  });

  it('rejects expired tokens and tokens signed for another purpose', async () => {
    const client = server.guest();
    await register(client);
    const claims = { sub: client.id, email: 'alice@example.com' };
    const expired = jwt.sign(claims, validEnv.JWT_EMAIL_SECRET, { expiresIn: -1 });
    const wrongKey = jwt.sign(claims, validEnv.JWT_ACCESS_SECRET);
    for (const token of [expired, wrongKey, 'garbage']) {
      const res = await client.send('get', `/auth/verify-email/${token}`);
      expect(res.status).toBe(400);
    }
    expect((await client.send('get', '/auth/me')).body).toMatchObject({ emailVerified: false });
  });

  it('resends the email on request', async () => {
    const client = server.guest();
    await register(client);
    expect((await client.send('post', '/auth/resend-verification')).status).toBe(204);
    expect(server.state.mailer.sent).toHaveLength(2);
  });
});

describe('login', () => {
  it('accepts the username or the email in any letter case', async () => {
    await server.user('alice');
    expect((await server.guest().login('ALICE')).status).toBe(200);
    expect((await server.guest().login('Alice@Example.com')).status).toBe(200);
  });

  it('gives the same answer for a wrong password and an unknown account', async () => {
    await server.user('alice');
    const wrong = await server.guest().login('alice', 'Wrong1234');
    const unknown = await server.guest().login('nobody', 'Wrong1234');
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(errorOf(wrong).message).toBe(errorOf(unknown).message);
    expect(errorOf(wrong).code).toBe('INVALID_CREDENTIALS');
  });

  it('locks after 5 failures, and looks the same for an unknown account', async () => {
    await server.user('alice');
    for (const name of ['alice', 'nobody']) {
      const client = server.guest();
      for (let i = 0; i < 5; i += 1) {
        expect((await client.login(name, 'Wrong1234')).status).toBe(401);
      }
      const res = await client.login(name);
      expect(res.status).toBe(429);
      expect(errorOf(res).message).toContain('15 minutes');
    }
  });

  it('counts failures by email and username together', async () => {
    await server.user('alice');
    const client = server.guest();
    for (let i = 0; i < 5; i += 1) {
      await client.login(i % 2 ? 'alice' : 'alice@example.com', 'Wrong1234');
    }
    expect((await client.login('alice')).status).toBe(429);
  });

  it('does not let parallel guesses past the limit', async () => {
    await server.user('alice');
    const guesses = Array.from({ length: 12 }, () => server.guest().login('alice', 'Wrong1234'));
    const statuses = (await Promise.all(guesses)).map((res) => res.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
  });

  it('forgets earlier failures after a success', async () => {
    await server.user('alice');
    const client = server.guest();
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < 4; i += 1) await client.login('alice', 'Wrong1234');
      expect((await client.login('alice')).status).toBe(200);
    }
  });

  it('limits failures per address across many accounts', async () => {
    const client = server.guest();
    let last = 0;
    for (let i = 0; i < 21; i += 1) last = (await client.login(`user${i}`, 'Wrong1234')).status;
    expect(last).toBe(429);
  });

  it('refuses objects where text is expected', async () => {
    await server.user('alice');
    const res = await server
      .guest()
      .send('post', '/auth/login', { identifier: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });
});

describe('refresh', () => {
  it('rotates both tokens and keeps the same session', async () => {
    const client = await server.user('alice');
    const before = refreshCookie(client);
    expect((await client.send('post', '/auth/refresh')).status).toBe(204);
    expect(refreshCookie(client)).not.toBe(before);
    expect(await isSignedIn(client)).toBe(true);
    expect(await SessionModel.countDocuments()).toBe(1);
  });

  it('works when the access token is gone', async () => {
    const client = await server.user('alice');
    client.cookies.delete('access_token');
    expect(await isSignedIn(client)).toBe(false);
    await client.send('post', '/auth/refresh');
    expect(await isSignedIn(client)).toBe(true);
  });

  it('ends every session when an old token is used again', async () => {
    const victim = await server.user('alice');
    const otherDevice = server.guest();
    await otherDevice.login('alice');
    const bystander = await server.user('bob');

    const thief = server.guest();
    thief.cookies.set('refresh_token', refreshCookie(victim));
    await victim.send('post', '/auth/refresh');

    const res = await thief.send('post', '/auth/refresh');
    expect(res.status).toBe(401);
    expect(await isSignedIn(victim)).toBe(false);
    expect((await victim.send('post', '/auth/refresh')).status).toBe(401);
    expect(await isSignedIn(otherDevice)).toBe(false);
    expect(await isSignedIn(bystander)).toBe(true);
  });

  it('lets only one of two simultaneous uses win', async () => {
    const client = await server.user('alice');
    const copy = server.guest();
    copy.cookies.set('refresh_token', refreshCookie(client));
    const results = await Promise.all([
      client.send('post', '/auth/refresh'),
      copy.send('post', '/auth/refresh'),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([204, 401]);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
  });

  it('does not end other sessions when a logged-out device tries to refresh', async () => {
    const client = await server.user('alice');
    const old = server.guest();
    await old.login('alice');
    const oldToken = refreshCookie(old);
    await old.send('post', '/auth/logout');
    old.cookies.set('refresh_token', oldToken);
    expect((await old.send('post', '/auth/refresh')).status).toBe(401);
    expect(await isSignedIn(client)).toBe(true);
  });

  it('refuses expired sessions', async () => {
    const client = await server.user('alice');
    await SessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await isSignedIn(client)).toBe(false);
    expect((await client.send('post', '/auth/refresh')).status).toBe(401);
  });

  it('is rate limited', async () => {
    const client = server.guest();
    let last = 0;
    for (let i = 0; i < 61; i += 1) last = (await client.send('post', '/auth/refresh')).status;
    expect(last).toBe(429);
  });
});

describe('logout and sessions', () => {
  it('ends only the current session, even for a copied access token', async () => {
    const client = await server.user('alice');
    const other = server.guest();
    await other.login('alice');
    const accessToken = client.cookies.get('access_token') ?? '';

    expect((await client.send('post', '/auth/logout')).status).toBe(204);
    expect(client.cookies.has('access_token')).toBe(false);
    client.cookies.set('access_token', accessToken);
    expect(await isSignedIn(client)).toBe(false);
    expect(await isSignedIn(other)).toBe(true);
  });

  it('logs out every device at once', async () => {
    const client = await server.user('alice');
    const other = server.guest();
    await other.login('alice');
    expect((await client.send('post', '/auth/logout-all')).status).toBe(204);
    expect(await isSignedIn(other)).toBe(false);
  });

  it('lists devices and ends a chosen one', async () => {
    const client = await server.user('alice');
    const other = server.guest();
    await other.login('alice');
    const sessions = (await client.send('get', '/auth/sessions')).body as SessionInfo[];
    expect(sessions).toHaveLength(2);
    expect(JSON.stringify(sessions)).not.toMatch(/hash/i);

    const target = sessions.find((session) => !session.current);
    expect((await client.send('delete', `/auth/sessions/${target?.id}`)).status).toBe(204);
    expect(await isSignedIn(other)).toBe(false);
    expect(await isSignedIn(client)).toBe(true);
  });

  it("cannot end someone else's session", async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const [session] = (await bob.send('get', '/auth/sessions')).body as SessionInfo[];
    expect((await alice.send('delete', `/auth/sessions/${session?.id}`)).status).toBe(404);
    expect(await isSignedIn(bob)).toBe(true);
  });
});

describe('password reset', () => {
  async function requestReset(email: string) {
    const res = await server.guest().send('post', '/auth/forgot-password', { email });
    expect(res.status).toBe(204);
  }

  it('sets a new password once, and ends every session', async () => {
    const client = await server.user('alice');
    await requestReset('alice@example.com');
    const token = await vi.waitFor(() => server.state.mailer.lastToken('reset-password'));
    const stored = await UserModel.findOne().select('+passwordReset').lean();
    expect(stored?.passwordReset?.tokenHash).not.toBe(token);

    const path = `/auth/reset-password/${token}`;
    const guest = server.guest();
    expect((await guest.send('post', path, { password: 'weak' })).status).toBe(400);
    expect((await guest.send('post', path, { password: 'NewPass123' })).status).toBe(204);
    expect((await guest.send('post', path, { password: 'Another123' })).status).toBe(400);

    expect(await isSignedIn(client)).toBe(false);
    expect((await server.guest().login('alice')).status).toBe(401);
    expect((await server.guest().login('alice', 'NewPass123')).status).toBe(200);
  });

  it('answers the same way for an unknown address and sends nothing', async () => {
    await server.user('alice');
    await requestReset('nobody@example.com');
    await requestReset('alice@example.com');
    await vi.waitFor(() => server.state.mailer.lastToken('reset-password'));
    expect(server.state.mailer.sent.map((email) => email.to)).toEqual(['alice@example.com']);
  });

  it('refuses expired tokens', async () => {
    await server.user('alice');
    await requestReset('alice@example.com');
    const token = await vi.waitFor(() => server.state.mailer.lastToken('reset-password'));
    await UserModel.updateMany({}, { $set: { 'passwordReset.expiresAt': new Date(0) } });
    const body = { password: 'NewPass123' };
    const res = await server.guest().send('post', `/auth/reset-password/${token}`, body);
    expect(res.status).toBe(400);
  });

  it('unlocks an account that had too many failures', async () => {
    await server.user('alice');
    for (let i = 0; i < 6; i += 1) await server.guest().login('alice', 'Wrong1234');
    await requestReset('alice@example.com');
    const token = await vi.waitFor(() => server.state.mailer.lastToken('reset-password'));
    const body = { password: 'NewPass123' };
    await server.guest().send('post', `/auth/reset-password/${token}`, body);
    expect((await server.guest().login('alice', 'NewPass123')).status).toBe(200);
  });

  it('is rate limited', async () => {
    const client = server.guest();
    const body = { email: 'alice@example.com' };
    for (let i = 0; i < 5; i += 1) await client.send('post', '/auth/forgot-password', body);
    expect((await client.send('post', '/auth/forgot-password', body)).status).toBe(429);
  });
});

describe('change password', () => {
  it('needs the current password and signs out other devices', async () => {
    const client = await server.user('alice');
    const other = server.guest();
    await other.login('alice');
    const change = (currentPassword: string) =>
      client.send('patch', '/auth/change-password', { currentPassword, newPassword: 'NewPass123' });

    expect(errorOf(await change('Wrong1234')).code).toBe('INVALID_CREDENTIALS');
    expect((await change(PASSWORD)).status).toBe(204);
    expect(await isSignedIn(client)).toBe(true);
    expect(await isSignedIn(other)).toBe(false);
    expect((await server.guest().login('alice', 'NewPass123')).status).toBe(200);
  });
});
