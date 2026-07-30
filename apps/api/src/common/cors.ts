import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

/**
 * E6-T6 (finding H13): `origin: true` reflects whatever `Origin` header the
 * caller sends. Pairing that with `credentials: true` means any origin can
 * make a credentialed request (cookies/auth headers) once `CORS_ORIGIN` is
 * ever set to `'*'`. `credentials: true` is only safe paired with an
 * explicit, known origin -- the wildcard case must not carry it. Extracted
 * as a pure function so this exact resolution is unit-testable without
 * booting the whole Nest application.
 */
export function resolveCorsOptions(corsOrigin: string): CorsOptions {
  const isWildcard = corsOrigin === '*';

  return {
    origin: isWildcard ? true : corsOrigin,
    credentials: !isWildcard,
  };
}
