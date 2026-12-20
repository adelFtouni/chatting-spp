import type { ApiErrorBody } from '@chat/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  PayloadTooLargeError,
} from '../utils/AppError';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`No route for ${req.method} ${req.path}`));
};

/** Translates errors thrown by libraries into our own types. */
function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;
  if (err instanceof multer.MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? new PayloadTooLargeError('That file is too large')
      : new BadRequestError('The upload could not be read');
  }
  if (err instanceof mongoose.Error.VersionError) {
    return new ConflictError('Someone else just changed this. Please try again.');
  }
  if (err instanceof Error && 'status' in err) {
    if (err.status === 413) return new PayloadTooLargeError();
    if (typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
      return new BadRequestError();
    }
  }
  return undefined;
}

// Express recognises error handlers by their four parameters.
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const appError = toAppError(err);
  if (!appError) req.log.error({ err }, 'Unhandled error');

  const body: ApiErrorBody = {
    error: {
      code: appError?.code ?? 'INTERNAL_ERROR',
      message: appError?.message ?? 'Something went wrong',
      // Always a string: see genReqId in requestLogger.
      requestId: req.id as string,
      ...(appError?.details && { details: appError.details }),
    },
  };
  res.status(appError?.statusCode ?? 500).json(body);
};
