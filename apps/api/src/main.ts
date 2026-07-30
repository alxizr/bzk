import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { ZodValidationPipe } from 'nestjs-zod';

import { resolveCorsOptions } from './common/cors.js';
import { AllExceptionsFilter } from './common/filters/index.js';
import { APP_CONFIG, type AppConfig } from './common/index.js';
import { AppModule } from './app.module.js';

const JSON_BODY_LIMIT = '100kb';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);

  app.useLogger(logger);
  app.enableShutdownHooks();
  // E6-T7 (finding H13): the only genuinely new dependency in the entire
  // remediation plan -- every other task uses an already-installed-but-
  // unused package. Justified here: this is a small Express-based API with
  // no CDN/reverse-proxy in front of it in this local setup, so response
  // headers like `X-Content-Type-Options: nosniff`, a locked-down
  // `Content-Security-Policy`, and `X-Frame-Options` are the app's own
  // responsibility, not someone else's. helmet is the standard, minimal way
  // to set them -- a handful of headers, no new runtime behavior, no config
  // surface this app needs to maintain beyond calling it.
  app.use(helmet());
  // E6-T7: a JSON body with no size limit lets any caller send an
  // arbitrarily large request and pay this process's memory/CPU to parse
  // it -- a trivial denial-of-service vector on an unauthenticated
  // endpoint. 100kb is generous for this app's actual payloads (a chat
  // turn's message list).
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  // E6-T1 (finding C5): AiChatRequestDto is the only route using a Zod DTO
  // today; ZodValidationPipe only validates params typed as a ZodDto class,
  // so this has no effect on other routes' plain-interface bodies.
  app.useGlobalPipes(new ZodValidationPipe());
  // E6-T5 (finding H13): a single stable error shape
  // ({statusCode, message, requestId}) for every thrown error, instead of
  // whatever Nest's default handling happens to produce per exception type.
  app.useGlobalFilters(new AllExceptionsFilter());

  const config = app.get<AppConfig>(APP_CONFIG);

  app.setGlobalPrefix('api');
  app.enableCors(resolveCorsOptions(config.corsOrigin));

  const swaggerConfig = new DocumentBuilder()
    .setTitle(config.appName)
    .setDescription('Local API for the BZK shopping copilot assignment')
    .setVersion(config.appVersion)
    .addTag('system')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(config.swaggerPath, app, document, {
    useGlobalPrefix: true,
  });

  await app.listen(config.apiPort, '0.0.0.0');

  logger.log(`[api] ${config.appName} listening on ${await app.getUrl()}`);
}

void bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
