import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Mailer } from './services/mailer';
import type { Realtime } from './sockets/realtime';
import type { StorageProvider } from './storage/StorageProvider';

/** Everything services need from the outside world. Tests replace the parts they care about. */
export interface AppContext {
  env: Env;
  logger: Logger;
  mailer: Mailer;
  storage: StorageProvider;
  realtime: Realtime;
}
