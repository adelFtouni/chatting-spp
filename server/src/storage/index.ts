import type { Env } from '../config/env';
import { DatabaseStorage } from './DatabaseStorage';
import { LocalStorage } from './LocalStorage';
import type { StorageProvider } from './StorageProvider';

export function createStorage(env: Pick<Env, 'STORAGE' | 'UPLOAD_DIR'>): StorageProvider {
  return env.STORAGE === 'database' ? new DatabaseStorage() : new LocalStorage(env.UPLOAD_DIR);
}
