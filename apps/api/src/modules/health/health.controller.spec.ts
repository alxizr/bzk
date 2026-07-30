import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../../common/index.js';
import { HealthController } from './health.controller.js';

const baseConfig: AppConfig = {
  nodeEnv: 'development',
  appName: 'BZK Shopping Copilot API',
  appVersion: '0.1.4',
  apiPort: 3001,
  corsOrigin: 'http://localhost:3000',
  swaggerPath: 'docs',
  dummyjsonBaseUrl: 'https://dummyjson.com',
  openAiApiKey: 'test-key',
  openAiModel: 'gpt-5.4-mini',
  databaseUrl: 'postgresql://postgres:postgres@localhost:15432/bzk',
  logLevel: 'info',
};

// Minimal stand-ins matching what PrismaHealthIndicator.pingCheck actually
// calls on a non-mongo client: $runCommandRaw first (expected to reject with
// the provider's "Use the mongodb provider" message), then $queryRawUnsafe.
function makeUpDb() {
  return {
    $runCommandRaw: async () => {
      throw new Error(
        'The postgresql provider does not support $runCommandRaw. Use the mongodb provider.',
      );
    },
    $queryRawUnsafe: async () => [{ '?column?': 1 }],
  } as unknown as import('../../infrastructure/db/index.js').PrismaClient;
}

function makeDownDb() {
  return {
    $runCommandRaw: async () => {
      throw new Error(
        'The postgresql provider does not support $runCommandRaw. Use the mongodb provider.',
      );
    },
    $queryRawUnsafe: async () => {
      throw new Error('connection refused');
    },
  } as unknown as import('../../infrastructure/db/index.js').PrismaClient;
}

describe('HealthController', () => {
  it('returns the current health snapshot', () => {
    const controller = new HealthController(baseConfig, makeUpDb());

    const response = controller.getHealth();

    expect(response).toMatchObject({
      status: 'ok',
      service: baseConfig.appName,
      version: baseConfig.appVersion,
      environment: baseConfig.nodeEnv,
      uptimeMs: expect.any(Number),
    });
    expect(new Date(response.timestamp).toString()).not.toBe('Invalid Date');
  });

  it('reports unhealthy once shutdown has begun, distinct from readiness (E6-T9, finding H9)', () => {
    const controller = new HealthController(baseConfig, makeUpDb());

    expect(controller.getHealth().status).toBe('ok');

    controller.onApplicationShutdown('SIGTERM');

    expect(() => controller.getHealth()).toThrow(ServiceUnavailableException);
  });

  it('marks readiness as ready when dependencies are configured and reachable', async () => {
    const controller = new HealthController(baseConfig, makeUpDb());

    await expect(controller.getReadiness()).resolves.toMatchObject({
      status: 'ready',
      service: baseConfig.appName,
      version: baseConfig.appVersion,
      configuration: 'ok',
      database: 'configured',
      openai: 'configured',
    });
  });

  it('marks readiness as degraded when dependencies are not configured', async () => {
    const controller = new HealthController(
      { ...baseConfig, databaseUrl: null, openAiApiKey: null },
      null,
    );

    await expect(controller.getReadiness()).resolves.toMatchObject({
      status: 'degraded',
      database: 'not-configured',
      openai: 'not-configured',
    });
  });

  it('marks readiness as degraded with database "down" when configured but unreachable', async () => {
    const controller = new HealthController(baseConfig, makeDownDb());

    await expect(controller.getReadiness()).resolves.toMatchObject({
      status: 'degraded',
      database: 'down',
      openai: 'configured',
    });
  });
});
