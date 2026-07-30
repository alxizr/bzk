import {
  Controller,
  Get,
  Inject,
  Logger,
  type OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthIndicatorService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';

import type {
  DependencyProbeState,
  HealthResponse,
  ReadinessResponse,
} from '@bzk/contracts';

import { APP_CONFIG, type AppConfig } from '../../common/index.js';
import { PrismaClient } from '../../infrastructure/db/index.js';
import { HealthResponseDto, ReadinessResponseDto } from './health.dto.js';

const PROBE_TIMEOUT_MS = 1500;

@Controller()
@ApiTags('system')
export class HealthController implements OnApplicationShutdown {
  private readonly logger = new Logger(HealthController.name);
  private readonly prismaHealthIndicator = new PrismaHealthIndicator(
    new HealthIndicatorService(),
  );
  // E6-T9 (finding H9): `/health` is a liveness probe -- it must stay cheap
  // (no I/O, unlike `/ready`'s real dependency probing) but still needs to
  // be *able* to fail, or an orchestrator can never tell a wedged/exiting
  // process from a healthy one. `enableShutdownHooks()` (main.ts) makes Nest
  // call `onApplicationShutdown` on every SIGTERM/SIGINT before the process
  // exits; flipping this flag there is the cheapest true signal available.
  private isShuttingDown = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PrismaClient) private readonly db: PrismaClient | null,
  ) {}

  onApplicationShutdown(signal?: string): void {
    this.isShuttingDown = true;
    this.logger.warn(
      `shutdown signal received${signal ? ` (${signal})` : ''} -- /health will now report unhealthy`,
    );
  }

  @Get('health')
  @ApiOperation({ summary: 'Get the API health status' })
  @ApiOkResponse({ type: HealthResponseDto })
  getHealth(): HealthResponse {
    // Distinct from `/ready`: this never depends on Postgres/OpenAI
    // configuration, only on this process's own shutdown state.
    if (this.isShuttingDown) {
      throw new ServiceUnavailableException(
        'Service is shutting down and is no longer accepting traffic.',
      );
    }

    const timestamp = new Date().toISOString();
    const uptimeMs = Math.round(process.uptime() * 1000);

    const response: HealthResponse = {
      status: 'ok',
      service: this.config.appName,
      version: this.config.appVersion,
      environment: this.config.nodeEnv,
      timestamp,
      uptimeMs,
    };

    this.logger.log(
      [
        'health check served',
        `status=${response.status}`,
        `service=${response.service}`,
        `version=${response.version}`,
        `environment=${response.environment}`,
        `uptimeMs=${response.uptimeMs}`,
      ].join(' '),
    );

    return response;
  }

  @Get('ready')
  @ApiOperation({ summary: 'Get the API readiness status' })
  @ApiOkResponse({ type: ReadinessResponseDto })
  async getReadiness(): Promise<ReadinessResponse> {
    const timestamp = new Date().toISOString();
    const database = await this.probeDatabase();
    // openai is reported as configured-only -- deliberately never probed
    // live, so a readiness check never spends a real token against the
    // quota-limited assignment key.
    const openai = this.config.openAiApiKey ? 'configured' : 'not-configured';
    const status: ReadinessResponse['status'] =
      database === 'configured' && openai === 'configured'
        ? 'ready'
        : 'degraded';

    const response: ReadinessResponse = {
      status,
      service: this.config.appName,
      version: this.config.appVersion,
      timestamp,
      configuration: 'ok',
      database,
      openai,
    };

    const message = [
      'readiness check served',
      `status=${response.status}`,
      `service=${response.service}`,
      `version=${response.version}`,
      `configuration=${response.configuration}`,
      `database=${response.database}`,
      `openai=${response.openai}`,
    ].join(' ');

    if (status === 'ready') {
      this.logger.log(message);
    } else {
      this.logger.warn(message);
    }

    return response;
  }

  private async probeDatabase(): Promise<DependencyProbeState> {
    if (!this.config.databaseUrl) {
      return 'not-configured';
    }

    if (!this.db) {
      return 'down';
    }

    try {
      const result = await withTimeout(
        this.prismaHealthIndicator.pingCheck('database', this.db),
        PROBE_TIMEOUT_MS,
      );
      return result.database?.status === 'up' ? 'configured' : 'down';
    } catch (error) {
      this.logger.debug(
        `database readiness probe failed: ${(error as Error).message}`,
      );
      return 'down';
    }
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`probe timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error as Error);
      },
    );
  });
}
