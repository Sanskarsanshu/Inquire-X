import { Global, Injectable, Logger, Module } from '@nestjs/common';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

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

      if (!res.ok) {
        this.logger.warn(`Resend returned HTTP ${res.status} for "${params.subject}"`);
        return { sent: false, provider: 'resend' };
      }

      return { sent: true, provider: 'resend' };
    } catch (err) {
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
