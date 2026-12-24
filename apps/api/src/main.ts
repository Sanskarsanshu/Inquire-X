import 'reflect-metadata';
import 'dotenv/config';
import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { timingSafeEqualStr } from './common/crypto.util';
import { ApiExceptionFilter } from './common/http.filter';
import { RealtimeService } from './realtime/realtime.module';

function resolveTrustProxyHops(): number {
  const rawHops = (process.env.TRUST_PROXY_HOPS || '').trim();
  if (rawHops !== '') {
    const parsed = Number(rawHops);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 5) {
      return parsed;
    }
  }
  if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === '1') {
    return 1;
  }
  return 0;
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  const requiredEnv = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'MFA_ENCRYPTION_KEY'];
  for (const key of requiredEnv) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  const trustProxyHops = resolveTrustProxyHops();
  if (trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }

  // Optional proxy-origin lock: when INTERNAL_PROXY_SECRET is set, reject direct origin bypasses
  // on /api/* and /socket.io/* while keeping Render's /health/* probes accessible.
  const internalProxySecret = (process.env.INTERNAL_PROXY_SECRET || '').trim();
  if (internalProxySecret) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const p = req.path || '';
      if (p === '/health/live' || p === '/health/ready') {
        next();
        return;
      }
      const provided = req.header('x-inquirex-proxy-secret') || '';
      if (!provided || !timingSafeEqualStr(provided, internalProxySecret)) {
        res.status(403).json({
          success: false,
          error: {
            code: 'FORBIDDEN_DIRECT_ORIGIN',
            message: 'Direct access to backend origin is not permitted.',
          },
        });
        return;
      }
      next();
    });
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
