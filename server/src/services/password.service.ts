import bcrypt from 'bcrypt';
import type { Env } from '../config/env';
import { LoginAttemptModel } from '../models/LoginAttempt';
import { RateLimitedError } from '../utils/AppError';
import { randomToken } from '../utils/crypto';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export function createPasswordService({ BCRYPT_COST }: Pick<Env, 'BCRYPT_COST'>) {
  const decoyHash = bcrypt.hash(randomToken(), BCRYPT_COST);

  /** Counts the attempt before checking it, so parallel guesses cannot slip past the limit. */
  async function countAttempt(key: string): Promise<void> {
    const now = new Date();
    const active = { $gt: ['$expiresAt', now] };
    const attempt = await LoginAttemptModel.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            count: { $cond: [active, { $add: ['$count', 1] }, 1] },
            expiresAt: { $cond: [active, '$expiresAt', new Date(now.getTime() + LOCK_MS)] },
          },
        },
      ],
      { upsert: true, returnDocument: 'after', updatePipeline: true },
    ).lean();
    if (attempt.count > MAX_FAILURES) {
      throw new RateLimitedError('Too many failed attempts. Try again in 15 minutes.');
    }
  }

  return {
    hash: (password: string) => bcrypt.hash(password, BCRYPT_COST),

    /**
     * Checks a password, allowing 5 failures per key in 15 minutes. Pass no hash when the
     * account does not exist: the check then fails after the same amount of work.
     */
    async verify(key: string, password: string, hash?: string): Promise<boolean> {
      await countAttempt(key);
      const matches = await bcrypt.compare(password, hash ?? (await decoyHash));
      if (!matches || !hash) return false;
      await LoginAttemptModel.deleteOne({ key });
      return true;
    },

    async clearFailures(key: string): Promise<void> {
      await LoginAttemptModel.deleteOne({ key });
    },
  };
}

export type PasswordService = ReturnType<typeof createPasswordService>;
