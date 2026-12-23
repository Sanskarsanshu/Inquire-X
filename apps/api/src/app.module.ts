import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdvocatesModule } from './advocates/advocates.module';
import { AiProvidersModule } from './ai-providers/ai-providers.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CallsModule } from './calls/calls.module';
import { EmailModule } from './common/email.module';
import { CsrfMiddleware, RequestIdMiddleware } from './common/http.filter';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RagModule } from './rag/rag.module';
import { ObjectStorageModule } from './rag/storage.service';
import { RealtimeModule } from './realtime/realtime.module';
import { ApiUsageModule } from './telemetry/api-usage.module';
import { TtsModule } from './tts/tts.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    ObjectStorageModule,
    AuditModule,
    ApiUsageModule,
    AiProvidersModule,
    RealtimeModule,
    EmailModule,
    AuthModule,
    UsersModule,
    AdvocatesModule,
    CallsModule,
    RagModule,
    TtsModule,
    HealthModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware, CsrfMiddleware).forRoutes('*');
  }
}
