import { z } from 'zod';

function isBareHttpOrigin(value: string): boolean {
  if (!/^https?:/.test(value) || !URL.canParse(value)) return false;
  return new URL(value).origin === value;
}

const origin = z.string().refine(isBareHttpOrigin, {
  message: 'must be a bare origin such as https://chat.example.com, with no path or trailing slash',
});

const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const iceUrls = (scheme: RegExp) =>
  z
    .string()
    .default('')
    .transform(list)
    .pipe(z.array(z.string().regex(scheme, 'has the wrong scheme')));

const secret = z.string().min(32, 'must be a random string of at least 32 characters');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),
    CLIENT_ORIGINS: z.string().transform(list).pipe(z.array(origin).min(1)),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
    JWT_ACCESS_SECRET: secret,
    JWT_EMAIL_SECRET: secret,
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    SMTP_URL: z
      .string()
      .regex(/^(smtps?:\/\/|$)/, 'must start with smtp:// or smtps://')
      .default(''),
    BREVO_API_KEY: z.string().default(''),
    MAIL_FROM: z.string().min(1),
    STORAGE: z.enum(['disk', 'database']).default('disk'),
    UPLOAD_DIR: z.string().min(1).default('uploads'),
    CLIENT_DIST_DIR: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    STUN_URLS: iceUrls(/^stuns?:/),
    TURN_URLS: iceUrls(/^turns?:/),
    TURN_USERNAME: z.string().default(''),
    TURN_CREDENTIAL: z.string().default(''),
  })
  .refine((env) => env.NODE_ENV === 'test' || env.BCRYPT_COST >= 12, {
    path: ['BCRYPT_COST'],
    message: 'must be at least 12',
  })
  .refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_EMAIL_SECRET, {
    path: ['JWT_EMAIL_SECRET'],
    message: 'must differ from JWT_ACCESS_SECRET',
  })
  .refine((env) => env.SMTP_URL || env.BREVO_API_KEY, {
    path: ['SMTP_URL'],
    message: 'or BREVO_API_KEY is needed to send email',
  })
  .refine((env) => env.TURN_URLS.length === 0 || (env.TURN_USERNAME && env.TURN_CREDENTIAL), {
    path: ['TURN_URLS'],
    message: 'needs TURN_USERNAME and TURN_CREDENTIAL',
  });

export type Env = z.infer<typeof envSchema>;

/** Validates configuration. Error messages name the variable but never print its value. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse({
    ...source,
    // Render sets its own variable to the public address of the service.
    CLIENT_ORIGINS: source.CLIENT_ORIGINS ?? source.RENDER_EXTERNAL_URL,
  });
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
