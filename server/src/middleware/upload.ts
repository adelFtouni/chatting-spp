import type { Request, RequestHandler } from 'express';
import multer from 'multer';
import { BadRequestError } from '../utils/AppError';

/**
 * Reads one uploaded `file` into memory. The limit keeps that safe, and lets the content be
 * checked before anything is stored.
 */
export function uploadFile(maxBytes: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 10, fieldSize: 20 * 1024 },
    defParamCharset: 'utf8',
  });
  return upload.single('file');
}

export function fileOf(req: Request): Express.Multer.File {
  if (!req.file) throw new BadRequestError('Choose a file to upload');
  return req.file;
}
