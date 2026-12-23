import 'reflect-metadata';
import 'dotenv/config';
import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/http.filter';
import { RealtimeService } from './realtime/realtime.module';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const requiredEnv = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'MFA_ENCRYPTION_KEY'];
  for (const key of requiredEnv) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === '1') {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      // Allow cross-origin <img>/<audio>/PDF responses between Vercel frontend and Render API
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '2mb' });
  app.use(cookieParser());

  const allowedOrigins = (process.env.WEB_URL || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Request-ID', 'Accept-Language'],
  });

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });

  // Strict mass-assignment protection: strips/rejects unexpected fields like role, isAdmin, isVerified
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new ApiExceptionFilter());

  const port = Number(process.env.PORT || process.env.API_PORT || 4000);
  await app.listen(port, '0.0.0.0');
  const realtime = app.get(RealtimeService);
  realtime.attach(app.getHttpServer());
  logger.log(`Inquire-X API + Socket.IO listening on http://0.0.0.0:${port}/api/v1`);
}

bootstrap().catch((err) => {
  console.error('Failed to start Inquire-X API:', err instanceof Error ? err.message : err);
  process.exit(1);
});
