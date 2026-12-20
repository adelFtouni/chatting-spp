import type { SessionInfo } from '@chat/shared';
import type { Types } from 'mongoose';
import type { AppContext } from '../context';
import { SessionModel } from '../models/Session';
import { NotFoundError, UnauthorizedError } from '../utils/AppError';
import { REFRESH_TOKEN_MS, type AuthTokens } from '../utils/cookies';
import { randomToken, sha256 } from '../utils/crypto';
import type { TokenService } from './token.service';

/** More than a week of refreshing every 15 minutes, which outlives any token. */
const USED_TOKENS_KEPT = 700;

export interface ClientInfo {
  userAgent: string;
  ip: string;
}

export function createSessionService({ logger, realtime }: AppContext, tokens: TokenService) {
  const live = () => ({ revokedAt: null, expiresAt: { $gt: new Date() } });

  async function revokeAll(userId: Types.ObjectId, exceptSessionId?: string): Promise<void> {
    const filter = {
      userId,
      revokedAt: null,
      ...(exceptSessionId && { _id: { $ne: exceptSessionId } }),
    };
    const sessions = await SessionModel.find(filter).select('_id').lean();
    await SessionModel.updateMany(filter, { $set: { revokedAt: new Date() } });
    for (const session of sessions) realtime.disconnectSession(session._id.toString());
  }

  return {
    revokeAll,

    async create(userId: Types.ObjectId, client: ClientInfo): Promise<AuthTokens> {
      const refreshToken = randomToken();
      const now = Date.now();
      const session = await SessionModel.create({
        userId,
        tokenHash: sha256(refreshToken),
        ...client,
        lastUsedAt: new Date(now),
        expiresAt: new Date(now + REFRESH_TOKEN_MS),
      });
      return {
        refreshToken,
        accessToken: tokens.signAccess(userId.toString(), session._id.toString()),
      };
    },

    /**
     * Exchanges a refresh token for a new pair. The swap is one atomic update, so when the same
     * token arrives twice only one request can win and the other counts as reuse.
     */
    async rotate(refreshToken: string, client: ClientInfo): Promise<AuthTokens> {
      const usedHash = sha256(refreshToken);
      const next = randomToken();
      const now = Date.now();
      const session = await SessionModel.findOneAndUpdate(
        { tokenHash: usedHash, ...live() },
        {
          $set: {
            tokenHash: sha256(next),
            ...client,
            lastUsedAt: new Date(now),
            expiresAt: new Date(now + REFRESH_TOKEN_MS),
          },
          $push: { usedTokenHashes: { $each: [usedHash], $slice: -USED_TOKENS_KEPT } },
        },
      ).lean();

      if (!session) {
        const reused = await SessionModel.findOne({ usedTokenHashes: usedHash }).lean();
        if (reused) {
          logger.warn(
            { userId: reused.userId, sessionId: reused._id },
            'Refresh token reused; revoking all sessions',
          );
          await revokeAll(reused.userId);
        }
        throw new UnauthorizedError('Your session has ended. Please log in again.');
      }
      return {
        refreshToken: next,
        accessToken: tokens.signAccess(session.userId.toString(), session._id.toString()),
      };
    },

    /** When the session ends, or null if it already has. */
    async expiry(sessionId: string, userId: string): Promise<Date | null> {
      const session = await SessionModel.findOne({ _id: sessionId, userId, ...live() })
        .select('expiresAt')
        .lean();
      return session?.expiresAt ?? null;
    },

    async revokeByToken(refreshToken: string): Promise<void> {
      const session = await SessionModel.findOneAndUpdate(
        { tokenHash: sha256(refreshToken), revokedAt: null },
        { $set: { revokedAt: new Date() } },
      ).lean();
      if (session) realtime.disconnectSession(session._id.toString());
    },

    async revoke(sessionId: string, userId: string): Promise<void> {
      const session = await SessionModel.findOneAndUpdate(
        { _id: sessionId, userId, ...live() },
        { $set: { revokedAt: new Date() } },
      ).lean();
      if (!session) throw new NotFoundError('That session has already ended');
      realtime.disconnectSession(sessionId);
    },

    async list(userId: string, currentSessionId: string): Promise<SessionInfo[]> {
      const sessions = await SessionModel.find({ userId, ...live() })
        .sort({ lastUsedAt: -1 })
        .lean();
      return sessions.map((session) => ({
        id: session._id.toString(),
        userAgent: session.userAgent,
        ip: session.ip,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        current: session._id.toString() === currentSessionId,
      }));
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
