import type {
  ArgumentsHost,
  ExceptionFilter} from '@nestjs/common';
import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import type { ApiErrorBody } from '@businessos/types';

/**
 * Converts every thrown error into the uniform error envelope defined in
 * packages/types. Unknown errors are logged server-side with full detail but
 * reduced to a generic message in the response — internal details must never
 * leak to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ url?: string; method?: string }>();

    const isHttpException = exception instanceof HttpException;
    const statusCode = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    if (!isHttpException || statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method ?? '?'} ${request.url ?? '?'} → ${statusCode}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    let message: string | string[];
    let code: string | undefined;

    if (isHttpException) {
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (
        typeof body === 'object' &&
        body !== null &&
        'message' in body
      ) {
        message = (body as { message: string | string[] }).message;
        code = (body as { code?: string }).code;
      } else {
        message = exception.message;
      }
    } else {
      message = 'Internal server error';
    }

    const payload: ApiErrorBody = {
      statusCode,
      message,
      ...(code ? { code } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    response.status(statusCode).json(payload);
  }
}
