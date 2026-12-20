import type { AppContext } from '../context';
import { createAuthService } from './auth.service';
import { createCallService, type CallTiming } from './call.service';
import { createConversationService } from './conversation.service';
import { createMessageService } from './message.service';
import { createPasswordService } from './password.service';
import { createSessionService } from './session.service';
import { createTokenService } from './token.service';
import { createUserService } from './user.service';

export function createServices(ctx: AppContext, options: { callTiming?: CallTiming } = {}) {
  const tokens = createTokenService(ctx.env);
  const sessions = createSessionService(ctx, tokens);
  const passwords = createPasswordService(ctx.env);
  const auth = createAuthService(ctx, tokens, sessions, passwords);
  const conversations = createConversationService(ctx);
  const messages = createMessageService(ctx, conversations);
  const users = createUserService(ctx, sessions, conversations);
  const calls = createCallService(ctx, conversations, options.callTiming);
  return { auth, sessions, passwords, conversations, messages, users, calls };
}

export type Services = ReturnType<typeof createServices>;
