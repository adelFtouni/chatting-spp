import type { Readable } from 'node:stream';

export interface ByteRange {
  start: number;
  /** Inclusive, as in HTTP. */
  end: number;
}

/** Where uploaded files live. Implement this interface to move from local disk to S3. */
export interface StorageProvider {
  put(key: string, data: Buffer): Promise<void>;
  /** Size in bytes, or null if there is no such file. */
  size(key: string): Promise<number | null>;
  read(key: string, range?: ByteRange): Readable;
  /** Succeeds if the file is already gone. */
  delete(key: string): Promise<void>;
}
