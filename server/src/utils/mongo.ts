import mongoose from 'mongoose';

/** The field that broke a unique index, or undefined for any other error. */
export function duplicateKeyField(err: unknown): string | undefined {
  if (!(err instanceof mongoose.mongo.MongoServerError) || err.code !== 11000) return undefined;
  return Object.keys((err.keyPattern ?? {}) as Record<string, unknown>)[0];
}
