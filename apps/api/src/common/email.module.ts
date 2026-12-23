import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ApiUsageService } from '../telemetry/api-usage.module';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly apiUsage: ApiUsageService) {}

  async sendTransactionalEmail(params: {
    to: string;
    subject: string;
    html: string;
  }): Promise<{ sent: boolean; provider: string }> {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM || 'Inquire-X <onboarding@resend.dev>';

    if (!apiKey) {
      this.logger.warn(`RESEND_API_KEY not configured; skipped email "${params.subject}"`);
      return { sent: false, provider: 'none' };
    }

    const t0 = Date.now();
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          html: params.html,
        }),
      });
      const latencyMs = Date.now() - t0;

      if (!res.ok) {
        this.apiUsage.record({
          provider: 'RESEND',
          service: 'email',
          envKeyName: 'RESEND_API_KEY',
          model: 'resend-v1',
          statusCode: res.status,
          success: false,
          latencyMs,
          inputUnits: 1,
          unitType: 'emails',
          errorCode: `HTTP_${res.status}`,
        });
        this.logger.warn(`Resend returned HTTP ${res.status} for "${params.subject}"`);
        return { sent: false, provider: 'resend' };
      }

      this.apiUsage.record({
        provider: 'RESEND',
        service: 'email',
        envKeyName: 'RESEND_API_KEY',
        model: 'resend-v1',
        statusCode: res.status,
        success: true,
        latencyMs,
        inputUnits: 1,
        unitType: 'emails',
      });
      return { sent: true, provider: 'resend' };
    } catch (err) {
      this.apiUsage.record({
        provider: 'RESEND',
        service: 'email',
        envKeyName: 'RESEND_API_KEY',
        model: 'resend-v1',
        statusCode: 502,
        success: false,
        latencyMs: Date.now() - t0,
        inputUnits: 1,
        unitType: 'emails',
        errorCode: 'NETWORK_ERROR',
      });
      this.logger.warn(
        `Resend delivery error for "${params.subject}": ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return { sent: false, provider: 'resend' };
    }
  }
}

@Global()
@Module({
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
