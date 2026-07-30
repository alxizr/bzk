import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ErrorResponseBody {
  statusCode: number;
  message: string;
  requestId: string;
}

/**
 * E6-T5 (finding H13): every thrown error -- HttpException or otherwise --
 * used to reach the client through Nest's default handling with no stable
 * shape and no way to correlate a client-visible error with the matching
 * server log line. This filter is the single place that shape is decided.
 * Uses `@nestjs/common`'s Logger (not a directly-injected pino instance):
 * `main.ts` calls `app.useLogger(pinoLogger)`, which redirects every
 * `Logger` instance in the app (including this one) through pino -- the
 * same convention `HealthController` already follows.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { id?: string }>();

    // E6-T7 follow-up: body-parser's payload-too-large error (thrown by the
    // `raw-body` library createError(413, ...)) is a plain Error with a
    // numeric `.status` property, not a NestJS HttpException -- it was
    // falling through to the generic 500 branch, discarding the real 413.
    // Live-verified: a >100kb POST body returned {"statusCode":500,...}
    // instead of 413 before this fix. Any error (Express/body-parser/other
    // middleware) exposing a valid HTTP status this way is now honored;
    // anything without one still defaults to 500.
    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : (extractNonNestStatus(exception) ?? HttpStatus.INTERNAL_SERVER_ERROR);
    const message =
      exception instanceof HttpException
        ? extractMessage(exception)
        : extractNonNestMessage(exception);
    const requestId = request.id ?? 'unknown';

    // requestId is included in the log line itself (not just relied upon
    // via pino-http's own per-request child logger context) so the
    // correlation holds regardless of how deep any AsyncLocalStorage-based
    // context propagation is configured -- this is the one guarantee the
    // task's verify step actually needs.
    this.logger.error(
      `requestId=${requestId} statusCode=${statusCode} message=${message}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    const body: ErrorResponseBody = { statusCode, message, requestId };
    response.status(statusCode).json(body);
  }
}

function extractMessage(exception: HttpException): string {
  const body = exception.getResponse();

  if (typeof body === 'string') {
    return body;
  }

  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = (body as { message: unknown }).message;

    if (typeof message === 'string') {
      return message;
    }

    if (Array.isArray(message)) {
      return message.join(', ');
    }
  }

  return exception.message;
}

function extractNonNestStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) {
    return undefined;
  }

  const candidate = exception as { status?: unknown; statusCode?: unknown };
  const status =
    typeof candidate.status === 'number'
      ? candidate.status
      : typeof candidate.statusCode === 'number'
        ? candidate.statusCode
        : undefined;

  // Only trust a value that looks like a real HTTP status -- an unrelated
  // number sitting on some other property must not be treated as an
  // intentional response code.
  return status !== undefined && status >= 400 && status < 600
    ? status
    : undefined;
}

function extractNonNestMessage(exception: unknown): string {
  // Only surface the exception's own message when it also carried a
  // legitimate HTTP status (i.e. it identified itself as a client/response-
  // level error, e.g. body-parser's "request entity too large", not an
  // unexpected internal failure) -- an arbitrary internal error's message
  // can leak implementation details and must stay generic.
  if (
    extractNonNestStatus(exception) !== undefined &&
    exception instanceof Error
  ) {
    return exception.message;
  }

  return 'Internal server error';
}
