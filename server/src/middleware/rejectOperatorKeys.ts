import type { RequestHandler } from 'express';
import { BadRequestError } from '../utils/AppError';

/** True if any key, at any depth, could be read by MongoDB as an operator or a path. */
export function hasOperatorKey(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === null || typeof current !== 'object') continue;
    for (const [key, child] of Object.entries(current)) {
      if (key.startsWith('$') || key.includes('.')) return true;
      pending.push(child);
    }
  }
  return false;
}

/**
 * Blocks NoSQL injection such as `{"email": {"$ne": null}}`. This is a second layer: route
 * schemas already reject objects where strings are expected. Requests are refused rather than
 * cleaned, so an attack is never turned into a different valid request.
 */
export const rejectOperatorKeys: RequestHandler = (req, _res, next) => {
  if (hasOperatorKey(req.body) || hasOperatorKey(req.query)) {
    next(new BadRequestError('The request contains invalid field names'));
    return;
  }
  next();
};
