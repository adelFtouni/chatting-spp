import type { FieldError } from '@chat/shared';
import type { Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../utils/AppError';

interface RequestSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

type Parsed<S extends RequestSchemas> = {
  [K in keyof S]: S[K] extends z.ZodType ? z.output<S[K]> : never;
};

type ValidatedHandler<S extends RequestSchemas> = (
  input: Parsed<S>,
  req: Request,
  res: Response,
) => Promise<void> | void;

/**
 * Parses a request and passes the result to the handler, so handlers only ever see validated,
 * fully typed input. Usage: `router.post('/', validated({ body: schema }, ({ body }, req, res) => ...))`
 */
export function validated<S extends RequestSchemas>(
  schemas: S,
  handler: ValidatedHandler<S>,
): RequestHandler {
  return async (req, res) => {
    const parsed: Record<string, unknown> = {};
    const errors: FieldError[] = [];

    for (const part of ['params', 'query', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = await schema.safeParseAsync(req[part]);
      if (result.success) {
        parsed[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          errors.push({ path: [part, ...issue.path].join('.'), message: issue.message });
        }
      }
    }

    if (errors.length > 0) throw new ValidationError(errors);
    await handler(parsed as Parsed<S>, req, res);
  };
}
