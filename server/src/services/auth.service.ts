import type {
  AccountUser,
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from '@chat/shared';
import type { AppContext } from '../context';
import { UserModel, type User } from '../models/User';
import { toAccountUser } from '../serializers/user';
import {
  BadRequestError,
  ConflictError,
  InvalidCredentialsError,
  UnauthorizedError,
} from '../utils/AppError';
import type { AuthTokens } from '../utils/cookies';
import { randomToken, sha256 } from '../utils/crypto';
import { duplicateKeyField } from '../utils/mongo';
import { passwordResetEmail, verificationEmail } from './mailer';
import type { PasswordService } from './password.service';
import type { ClientInfo, SessionService } from './session.service';
import type { TokenService } from './token.service';

const RESET_TOKEN_MS = 60 * 60 * 1000;

export interface AuthState {
  user: User;
  sessionId: string;
}

interface SignedIn {
  user: AccountUser;
  tokens: AuthTokens;
}

export function createAuthService(
  { env, logger, mailer }: AppContext,
  tokens: TokenService,
  sessions: SessionService,
  passwords: PasswordService,
) {
  const clientUrl = env.CLIENT_ORIGINS[0] ?? '';
  const invalidLink = () => new BadRequestError('This link is invalid or has expired');
  /** Key under which password failures for an account are counted. */
  const accountKey = (user: Pick<User, '_id'>) => `user:${user._id.toString()}`;

  async function sendVerification(user: User): Promise<void> {
    const token = tokens.signEmail(user._id.toString(), user.email);
    await mailer.send(
      verificationEmail(user.email, user.displayName, `${clientUrl}/verify-email/${token}`),
    );
  }

  async function confirmPassword(user: User, password: string): Promise<void> {
    const found = await UserModel.findById(user._id).select('+passwordHash').lean();
    if (!(await passwords.verify(accountKey(user), password, found?.passwordHash))) {
      throw new InvalidCredentialsError('Your current password is incorrect');
    }
  }

  function takenError(field: string): ConflictError {
    const message =
      field === 'email' ? 'That email is already registered' : 'That username is taken';
    return new ConflictError(message, [{ path: `body.${field}`, message }]);
  }

  return {
    confirmPassword,

    async register(input: RegisterInput, client: ClientInfo): Promise<SignedIn> {
      const { password, ...profile } = input;
      const existing = await UserModel.findOne({
        $or: [{ email: input.email }, { username: input.username }],
      }).lean();
      if (existing) throw takenError(existing.email === input.email ? 'email' : 'username');

      const passwordHash = await passwords.hash(password);
      let user: User;
      try {
        user = (await UserModel.create({ ...profile, passwordHash })).toObject();
      } catch (err) {
        const field = duplicateKeyField(err);
        throw field ? takenError(field) : err;
      }
      // The account is usable without this email, and the user can ask for another one.
      sendVerification(user).catch((err: unknown) =>
        logger.error({ err, userId: user._id }, 'Could not send the verification email'),
      );
      return { user: toAccountUser(user), tokens: await sessions.create(user._id, client) };
    },

    async login({ identifier, password }: LoginInput, client: ClientInfo): Promise<SignedIn> {
      const user = await UserModel.findOne({
        ...(identifier.includes('@') ? { email: identifier } : { username: identifier }),
        deletedAt: null,
      })
        .select('+passwordHash')
        .lean();
      // Unknown accounts lock too. Otherwise a lock would confirm that an account exists.
      const key = user ? accountKey(user) : `unknown:${sha256(identifier)}`;
      const valid = await passwords.verify(key, password, user?.passwordHash);
      if (!user || !valid) {
        throw new InvalidCredentialsError('The email, username or password is incorrect');
      }
      return { user: toAccountUser(user), tokens: await sessions.create(user._id, client) };
    },

    /** Identifies a request or a socket. The session is looked up so that logout is immediate. */
    async authenticate(accessToken: string | undefined): Promise<AuthState> {
      const claims = accessToken ? tokens.verifyAccess(accessToken) : null;
      if (!claims) throw new UnauthorizedError();
      const [expiry, user] = await Promise.all([
        sessions.expiry(claims.sid, claims.sub),
        UserModel.findOne({ _id: claims.sub, deletedAt: null }).lean(),
      ]);
      if (!expiry || !user) throw new UnauthorizedError();
      return { user, sessionId: claims.sid };
    },

    async verifyEmail(token: string): Promise<void> {
      const claims = tokens.verifyEmail(token);
      if (!claims) throw invalidLink();
      const user = { _id: claims.sub, email: claims.email, deletedAt: null };
      await UserModel.updateOne(
        { ...user, emailVerifiedAt: null },
        { $set: { emailVerifiedAt: new Date() } },
      );
      // Opening the link a second time is fine: the address is verified either way.
      if (!(await UserModel.exists(user))) throw invalidLink();
    },

    async resendVerification(user: User): Promise<void> {
      if (!user.emailVerifiedAt) await sendVerification(user);
    },

    /**
     * Returns before doing any work, so neither the answer nor its timing shows whether the
     * account exists.
     */
    forgotPassword(email: string): void {
      const run = async () => {
        const token = randomToken();
        const passwordReset = {
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + RESET_TOKEN_MS),
        };
        const user = await UserModel.findOneAndUpdate(
          { email, deletedAt: null },
          { $set: { passwordReset } },
        ).lean();
        if (!user) return;
        await mailer.send(
          passwordResetEmail(user.email, user.displayName, `${clientUrl}/reset-password/${token}`),
        );
      };
      run().catch((err: unknown) => logger.error({ err }, 'Could not send the reset email'));
    },

    async resetPassword(token: string, { password }: ResetPasswordInput): Promise<void> {
      const filter = {
        'passwordReset.tokenHash': sha256(token),
        'passwordReset.expiresAt': { $gt: new Date() },
        deletedAt: null,
      };
      if (!(await UserModel.exists(filter))) throw invalidLink();

      // Matching the token again in the update makes it work only once.
      const passwordHash = await passwords.hash(password);
      const user = await UserModel.findOneAndUpdate(filter, {
        $set: { passwordHash, passwordReset: null },
      }).lean();
      if (!user) throw invalidLink();
      await Promise.all([sessions.revokeAll(user._id), passwords.clearFailures(accountKey(user))]);
    },

    /** Also signs out every other device. */
    async changePassword(auth: AuthState, input: ChangePasswordInput): Promise<void> {
      await confirmPassword(auth.user, input.currentPassword);
      const passwordHash = await passwords.hash(input.newPassword);
      await UserModel.updateOne(
        { _id: auth.user._id },
        { $set: { passwordHash, passwordReset: null } },
      );
      await sessions.revokeAll(auth.user._id, auth.sessionId);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
