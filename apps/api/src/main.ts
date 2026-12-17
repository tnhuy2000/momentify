
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';

import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import { AppModule } from './app.module';

async function bootstrap() {
  const app =
    await NestFactory.create<NestExpressApplication>(
      AppModule,
      {
        bodyParser: false,
      },
    );

  const configService =
    app.get(ConfigService);

  // ============================================================
  // SECURITY HEADERS
  // ============================================================

  app.use(helmet());

  // ============================================================
  // BODY SIZE LIMIT
  // ============================================================

  app.useBodyParser('json', {
    limit: '1mb',
  });

  app.useBodyParser('urlencoded', {
    limit: '100kb',
    extended: true,
    parameterLimit: 100,
  });

  // ============================================================
  // COOKIE PARSER
  // ============================================================

  app.use(cookieParser());

  // ============================================================
  // GLOBAL API PREFIX
  // ============================================================

  app.setGlobalPrefix('api/v1');

  // ============================================================
  // CORS
  // ============================================================

  const corsOrigins = configService
    .get<string>(
      'CORS_ORIGINS',
      'http://localhost:3000,http://localhost:3001',
    )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,

    methods: [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'OPTIONS',
    ],

    allowedHeaders: [
      'Content-Type',
      'Authorization',
    ],
  });

  // ============================================================
  // GLOBAL VALIDATION
  // ============================================================

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,

      validationError: {
        target: false,
        value: false,
      },
    }),
  );

  // ============================================================
  // SHUTDOWN HOOKS
  // ============================================================

  app.enableShutdownHooks();

  const port =
    configService.get<number>('PORT', 4000);

  await app.listen(port);
}

void bootstrap();
