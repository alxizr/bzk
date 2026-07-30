import { describe, expect, it, vi } from 'vitest';
import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';

import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createHost(requestId?: string) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const response = { status };
  const request = { id: requestId };

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('AllExceptionsFilter (E6-T5, finding H13)', () => {
  it('formats an HttpException into {statusCode, message, requestId}', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHost('req-123');

    filter.catch(new HttpException('Conversation not found.', 404), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      message: 'Conversation not found.',
      requestId: 'req-123',
    });
  });

  it('extracts the message from a class-validator style array body', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = createHost('req-456');

    filter.catch(
      new HttpException(
        { statusCode: 400, message: ['title should not be empty'] },
        400,
      ),
      host,
    );

    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      message: 'title should not be empty',
      requestId: 'req-456',
    });
  });

  it('maps a non-HttpException error to a generic 500 without leaking internals', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHost('req-789');

    filter.catch(new Error('secret stack trace detail'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      requestId: 'req-789',
    });
  });

  it('honors a real HTTP status from a non-Nest error (e.g. body-parser payload-too-large) instead of forcing 500', () => {
    // Live-verified bug: a >100kb POST body returned
    // {"statusCode":500,"message":"Internal server error"} instead of 413
    // before this fix, because raw-body's createError(413, ...) produces a
    // plain Error with a `.status` property, not an HttpException.
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHost('req-413');
    const payloadTooLarge = Object.assign(
      new Error('request entity too large'),
      { status: 413, type: 'entity.too.large' },
    );

    filter.catch(payloadTooLarge, host);

    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith({
      statusCode: 413,
      message: 'request entity too large',
      requestId: 'req-413',
    });
  });

  it('does not trust an unrelated numeric `.status` on a genuine internal error as an HTTP code', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = createHost('req-999');
    const weirdInternalError = Object.assign(new Error('db pool exhausted'), {
      status: 3, // not a real HTTP status
    });

    filter.catch(weirdInternalError, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      requestId: 'req-999',
    });
  });

  it('falls back to "unknown" when no request id was assigned', () => {
    const filter = new AllExceptionsFilter();
    const { host, json } = createHost(undefined);

    filter.catch(new HttpException('Bad request', 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'unknown' }),
    );
  });
});
