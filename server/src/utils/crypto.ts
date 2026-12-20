import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 bits of randomness, safe to use in URLs. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Random tokens have too much entropy to guess, so a fast hash is enough to store them. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
