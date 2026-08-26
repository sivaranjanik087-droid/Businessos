import { z } from 'zod';

/**
 * Runtime environment contract for the API process.
 * The app refuses to boot if required variables are missing or malformed —
 * configuration errors must surface at startup, never mid-request.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.string().url(),
  CORS_ORIGIN: z
    .string()
    .url()
    .refine(
      (v) => v.startsWith('http://localhost') || v.startsWith('https://'),
      (v) => ({ message: `CORS_ORIGIN must use https in production: ${v}` }),
    )
    .default('http://localhost:5174'),

  // Auth — separate secrets so a leaked access-token secret cannot mint
  // refresh tokens. Generate with: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900), // 15 min
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(604800), // 7 d

  // Rate limiting (requests per window)
  THROTTLE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
