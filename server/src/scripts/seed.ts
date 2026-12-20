/** Creates verified demo users and a few conversations. Safe to run more than once. */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { parseEnv } from '../config/env';
import { createLogger } from '../config/logger';
import type { AppContext } from '../context';
import { UserModel } from '../models/User';
import { createServices } from '../services';
import { SmtpMailer } from '../services/mailer';
import { Realtime } from '../sockets/realtime';
import { LocalStorage } from '../storage/LocalStorage';

const DEMO_PASSWORD = 'Password123';
const PEOPLE = [
  { username: 'alice', displayName: 'Alice Martin', bio: 'Usually around in the mornings.' },
  { username: 'bob', displayName: 'Bob Keller', bio: '' },
  { username: 'carol', displayName: 'Carol Haddad', bio: 'Call me, do not write essays.' },
  { username: 'dave', displayName: 'Dave Okafor', bio: '' },
];

const env = parseEnv(process.env);
const logger = createLogger(env);

async function seed(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Demo users have a public password, so they are never created in production');
  }
  await connectDatabase(env.MONGODB_URI, logger);
  const ctx: AppContext = {
    env,
    logger,
    mailer: new SmtpMailer(env),
    storage: new LocalStorage(env.UPLOAD_DIR),
    realtime: new Realtime(),
  };
  const { conversations, messages } = createServices(ctx);

  if (await UserModel.exists({ username: PEOPLE[0]?.username })) {
    logger.info('Demo users already exist, so nothing was changed');
    return;
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_COST);
  const ids = new Map<string, Types.ObjectId>();
  for (const person of PEOPLE) {
    const user = await UserModel.create({
      ...person,
      email: `${person.username}@example.com`,
      passwordHash,
      emailVerifiedAt: new Date(),
    });
    ids.set(person.username, user._id);
  }
  const idOf = (username: string): Types.ObjectId => {
    const id = ids.get(username);
    if (!id) throw new Error(`Unknown demo user ${username}`);
    return id;
  };
  const say = (conversationId: string, username: string, content: string) =>
    messages.send(idOf(username), { conversationId, clientId: randomUUID(), content });

  const direct = await conversations.openDirect(idOf('alice'), idOf('bob').toString());
  await say(direct.id, 'bob', 'Hi Alice, did you book the room for Thursday?');
  await say(direct.id, 'alice', 'Yes, 2 pm in the small one.');
  await say(direct.id, 'bob', 'Perfect, thanks!');

  const group = await conversations.createGroup(
    idOf('alice'),
    'Weekend hike',
    ['bob', 'carol', 'dave'].map((name) => idOf(name).toString()),
  );
  await say(group.id, 'carol', 'Forecast says sun on Saturday.');
  await say(group.id, 'dave', 'Great, I can drive. Who needs a lift?');

  logger.info({ users: PEOPLE.map((person) => person.username) }, 'Demo data created');
}

seed()
  .catch((err: unknown) => {
    logger.error({ err }, 'Could not create demo data');
    process.exitCode = 1;
  })
  .finally(() => void disconnectDatabase());
