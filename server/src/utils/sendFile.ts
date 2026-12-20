import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import type { StorageProvider } from '../storage/StorageProvider';
import { NotFoundError } from './AppError';

interface StoredFile {
  key: string;
  mimeType: string;
  name?: string;
  cacheSeconds: number;
}

/** Streams a stored file. Supports byte ranges, which browsers need to seek in audio. */
export async function sendStoredFile(
  req: Request,
  res: Response,
  storage: StorageProvider,
  file: StoredFile,
): Promise<void> {
  const size = await storage.size(file.key);
  if (size === null) throw new NotFoundError('File not found');

  // Only media opens in the browser. Everything else downloads, and nothing can run scripts.
  const inline = /^(image|audio)\//.test(file.mimeType);
  if (file.name && !inline) res.attachment(file.name);
  res.type(file.mimeType);
  res.set({
    'Cache-Control': `private, max-age=${file.cacheSeconds}, immutable`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Accept-Ranges': 'bytes',
  });

  const ranges = req.range(size);
  if (ranges === -1) {
    res.status(416).set('Content-Range', `bytes */${size}`).end();
    return;
  }
  const range = Array.isArray(ranges) && ranges.length === 1 ? ranges[0] : undefined;
  if (range) {
    res.status(206).set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  }
  res.set('Content-Length', String(range ? range.end - range.start + 1 : size));

  try {
    await pipeline(storage.read(file.key, range), res);
  } catch (err) {
    // The browser stopped downloading, for example because the user left the page.
    if (err instanceof Error && 'code' in err && err.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    throw err;
  }
}
