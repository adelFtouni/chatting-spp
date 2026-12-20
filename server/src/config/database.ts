import mongoose from 'mongoose';
import type { Logger } from 'pino';

export async function connectDatabase(uri: string, logger: Logger): Promise<void> {
  // Reject filters on fields a schema does not define instead of silently dropping them,
  // which would turn a typo into "match everything".
  mongoose.set('strictQuery', 'throw');

  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB error'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  // Unique indexes enforce rules such as one account per email, so wait until they exist.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info({ database: mongoose.connection.name }, 'MongoDB connected');
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
