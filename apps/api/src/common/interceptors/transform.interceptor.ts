import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor} from '@nestjs/common';
import {
  Injectable
} from '@nestjs/common';
import type { ApiResponse } from '@businessos/types';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

const SENSITIVE_KEYS = new Set([
  'passwordHash',
  'passwordResetTokenHash',
  'passwordResetTokenExpiresAt',
  'emailVerifyTokenHash',
  'emailVerifyTokenExpiresAt',
  'refreshTokenHash',
  'hashedRefreshToken',
]);

function stripSensitive(obj: unknown): unknown {
  if (obj == null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripSensitive);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    out[k] = stripSensitive(v);
  }
  return out;
}

/**
 * Wraps every successful response in the uniform `{ data }` envelope defined
 * in packages/types. Error responses use the matching ApiErrorBody shape
 * (see AllExceptionsFilter). Sensitive fields are stripped as a safety net.
 */
@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiResponse<T>>
{
  intercept(
    _context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiResponse<T>> {
    return next.handle().pipe(map((data) => ({ data: stripSensitive(data) as T })));
  }
}
