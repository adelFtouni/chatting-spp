import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import type { ByteRange, StorageProvider } from './StorageProvider';

/** Keeps files in MongoDB (GridFS), for hosts that erase the local disk at every restart. */
export class DatabaseStorage implements StorageProvider {
  private get bucket() {
    const { db } = mongoose.connection;
    if (!db) throw new Error('Files are stored in MongoDB, which is not connected');
    return new mongoose.mongo.GridFSBucket(db, { bucketName: 'uploads' });
  }

  async put(key: string, data: Buffer): Promise<void> {
    await pipeline([data], this.bucket.openUploadStream(key));
  }

  async size(key: string): Promise<number | null> {
    const file = await this.bucket.find({ filename: key }).next();
    return file?.length ?? null;
  }

  read(key: string, range?: ByteRange): Readable {
    // GridFS leaves out the last byte of a range, HTTP includes it.
    const options = range && { start: range.start, end: range.end + 1 };
    return this.bucket.openDownloadStreamByName(key, options);
  }

  async delete(key: string): Promise<void> {
    const { bucket } = this;
    const files = await bucket.find({ filename: key }).toArray();
    await Promise.all(files.map((file) => bucket.delete(file._id)));
  }
}
