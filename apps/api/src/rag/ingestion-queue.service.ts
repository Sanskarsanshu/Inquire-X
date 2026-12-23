import crypto from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { KnowledgeBaseJobStatus, KnowledgeBaseJobType } from '@prisma/client';
import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaService } from '../prisma/prisma.module';

export interface IngestionJobPayload {
  jobId: string;
  correlationId: string;
  documentId: string;
  versionId: string;
  kind: 'PDF' | 'DOCX' | 'TXT';
  isReplacementWhilePublished: boolean;
  jobType: KnowledgeBaseJobType;
}

type JobExecutor = (payload: IngestionJobPayload) => Promise<void>;

const QUEUE_NAME = 'inquirex-kb-ingestion';

@Injectable()
export class IngestionQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IngestionQueueService.name);
  private executor: JobExecutor | null = null;
  private redisConn: IORedis | null = null;
  private bullQueue: Queue<IngestionJobPayload> | null = null;
  private bullWorker: Worker<IngestionJobPayload> | null = null;
  private activeLocalJobs = new Set<string>();
  private localPendingQueue: IngestionJobPayload[] = [];
  private localRunningCount = 0;
  private recoveryTimer: NodeJS.Timeout | null = null;
  private shuttingDown = false;

  private getWorkerConcurrency(): number {
    return Math.max(1, Number(process.env.KB_WORKER_CONCURRENCY || 1));
  }

  constructor(private readonly prisma: PrismaService) {}

  registerExecutor(fn: JobExecutor): void {
    this.executor = fn;
  }

  getQueueBackend(): 'BULLMQ_REDIS' | 'DB_WORKER' {
    return this.bullQueue ? 'BULLMQ_REDIS' : 'DB_WORKER';
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      let workerRedis: IORedis | null = null;
      let initialConnected = false;
      try {
        const useTls = redisUrl.toLowerCase().startsWith('rediss://');
        this.redisConn = new IORedis(redisUrl, {
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
          lazyConnect: true,
          connectTimeout: 4000,
          ...(useTls ? { tls: {} } : {}),
          retryStrategy: (times) => {
            if (!initialConnected) return times <= 2 ? 400 : null;
            return Math.min(times * 1000, 15_000);
          },
        });
        this.redisConn.on('error', (err) => {
          this.logger.warn(`Redis connection error: ${err?.message || 'connection failed'}`);
        });

        await this.redisConn.connect();
        initialConnected = true;

        workerRedis = this.redisConn.duplicate();
        workerRedis.on('error', (err) => {
          this.logger.warn(`Redis worker connection error: ${err?.message || 'connection failed'}`);
        });

        this.bullQueue = new Queue<IngestionJobPayload>(QUEUE_NAME, {
          connection: this.redisConn as never,
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 3000 },
            removeOnComplete: 200,
            removeOnFail: 200,
          },
        });
        this.bullWorker = new Worker<IngestionJobPayload>(
          QUEUE_NAME,
          async (job: Job<IngestionJobPayload>) => {
            await this.executeTrackedJob(job.data);
          },
          {
            connection: workerRedis as never,
            concurrency: Math.max(1, Number(process.env.KB_WORKER_CONCURRENCY || 2)),
          },
        );
        this.bullWorker.on('failed', (job, err) => {
          this.logger.warn(
            `BullMQ KB job ${job?.id ?? 'unknown'} failed: ${err?.message ?? 'unknown'}`,
          );
        });
        this.bullWorker.on('error', (err) => {
          this.logger.warn(`BullMQ worker error: ${err?.message ?? 'unknown'}`);
        });
        this.logger.log(`KB ingestion queue initialized with BullMQ + Redis (${QUEUE_NAME}).`);
      } catch (err) {
        this.logger.warn(
          `Redis unavailable (${err instanceof Error ? err.message : String(err)}); using PostgreSQL persistent DB_WORKER queue.`,
        );
        await workerRedis?.quit().catch(() => {});
        await this.cleanupRedis();
      }
    } else {
      this.logger.log(
        'REDIS_URL not configured; using PostgreSQL persistent DB_WORKER queue with crash recovery & exponential backoff.',
      );
    }

    // Recover any interrupted RUNNING/QUEUED DB jobs after worker restart
    this.recoveryTimer = setTimeout(() => {
      void this.recoverPendingDbJobs();
    }, 2500);
  }

  private async cleanupRedis(): Promise<void> {
    await this.bullWorker?.close().catch(() => {});
    await this.bullQueue?.close().catch(() => {});
    await this.redisConn?.quit().catch(() => {});
    this.bullWorker = null;
    this.bullQueue = null;
    this.redisConn = null;
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    await this.cleanupRedis();
  }

  async enqueueJob(input: {
    documentId: string;
    versionId: string;
    kind: 'PDF' | 'DOCX' | 'TXT';
    isReplacementWhilePublished: boolean;
    jobType: KnowledgeBaseJobType;
    correlationId?: string;
  }): Promise<{ jobId: string; correlationId: string; queueBackend: string }> {
    const correlationId = input.correlationId || `kb_${crypto.randomUUID().slice(0, 12)}`;

    // Prevent duplicate active jobs for the exact same version
    const existingActive = await this.prisma.knowledgeBaseIngestionJob.findFirst({
      where: {
        versionId: input.versionId,
        status: { in: [KnowledgeBaseJobStatus.QUEUED, KnowledgeBaseJobStatus.RUNNING] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existingActive) {
      return {
        jobId: existingActive.id,
        correlationId: existingActive.correlationId,
        queueBackend: existingActive.queueBackend,
      };
    }

    const queueBackend = this.getQueueBackend();
    const record = await this.prisma.knowledgeBaseIngestionJob.create({
      data: {
        correlationId,
        documentId: input.documentId,
        versionId: input.versionId,
        jobType: input.jobType,
        status: KnowledgeBaseJobStatus.QUEUED,
        queueBackend,
        maxAttempts: 3,
        progressPct: 5,
        stage: 'QUEUED',
      },
    });

    const payload: IngestionJobPayload = {
      jobId: record.id,
      correlationId,
      documentId: input.documentId,
      versionId: input.versionId,
      kind: input.kind,
      isReplacementWhilePublished: input.isReplacementWhilePublished,
      jobType: input.jobType,
    };

    if (this.bullQueue) {
      await this.bullQueue.add(input.jobType, payload, {
        jobId: `${input.versionId}_${record.id}`,
      });
    } else {
      this.scheduleLocalExecution(payload, 0);
    }

    return { jobId: record.id, correlationId, queueBackend };
  }

  private scheduleLocalExecution(payload: IngestionJobPayload, delayMs: number): void {
    if (this.shuttingDown) return;
    if (this.activeLocalJobs.has(payload.jobId)) return;
    this.activeLocalJobs.add(payload.jobId);

    const enqueue = () => {
      if (this.shuttingDown) {
        this.activeLocalJobs.delete(payload.jobId);
        return;
      }
      this.localPendingQueue.push(payload);
      this.drainLocalQueue();
    };
    if (delayMs > 0) setTimeout(enqueue, delayMs);
    else setImmediate(enqueue);
  }

  private drainLocalQueue(): void {
    if (this.shuttingDown) return;
    const maxConcurrency = this.getWorkerConcurrency();
    while (this.localRunningCount < maxConcurrency && this.localPendingQueue.length > 0) {
      const next = this.localPendingQueue.shift()!;
      this.localRunningCount += 1;
      void this.executeTrackedJob(next).finally(() => {
        this.localRunningCount = Math.max(0, this.localRunningCount - 1);
        this.activeLocalJobs.delete(next.jobId);
        this.drainLocalQueue();
      });
    }
  }

  private async executeTrackedJob(payload: IngestionJobPayload): Promise<void> {
    if (!this.executor || this.shuttingDown) return;

    const jobRow = await this.prisma.knowledgeBaseIngestionJob.findUnique({
      where: { id: payload.jobId },
    });
    if (!jobRow || jobRow.status === KnowledgeBaseJobStatus.COMPLETED) return;

    const nextAttempt = jobRow.attempts + 1;
    await this.prisma.knowledgeBaseIngestionJob.update({
      where: { id: payload.jobId },
      data: {
        status: KnowledgeBaseJobStatus.RUNNING,
        attempts: nextAttempt,
        startedAt: jobRow.startedAt ?? new Date(),
        stage: 'RUNNING',
        errorMessage: null,
      },
    });

    try {
      await this.executor(payload);
      await this.prisma.knowledgeBaseIngestionJob.update({
        where: { id: payload.jobId },
        data: {
          status: KnowledgeBaseJobStatus.COMPLETED,
          progressPct: 100,
          stage: 'COMPLETED',
          completedAt: new Date(),
          errorMessage: null,
        },
      });
    } catch (err) {
      const safeMsg =
        err instanceof Error
          ? err.message.replace(/([A-Za-z]:\\|\/[\w.-]+\/)[^\s]+/g, '[path]').slice(0, 380)
          : 'Ingestion job failed.';

      const isQuotaExhausted = /QUOTA_EXCEEDED|daily neuron|insufficient quota/i.test(safeMsg);
      const isTransient =
        !isQuotaExhausted &&
        /timeout|ECONNREFUSED|ECONNRESET|503|502|429|network|abort/i.test(safeMsg);
      const canRetry = isTransient && nextAttempt < jobRow.maxAttempts;

      if (canRetry) {
        const backoffMs = Math.min(30_000, 2000 * Math.pow(2, nextAttempt - 1));
        await this.prisma.knowledgeBaseIngestionJob.update({
          where: { id: payload.jobId },
          data: {
            status: KnowledgeBaseJobStatus.QUEUED,
            stage: `RETRY_SCHEDULED_${nextAttempt}`,
            errorMessage: safeMsg,
            nextRunAt: new Date(Date.now() + backoffMs),
          },
        });
        if (!this.bullQueue) {
          this.activeLocalJobs.delete(payload.jobId);
          this.scheduleLocalExecution(payload, backoffMs);
        } else {
          throw err; // Let BullMQ manage exponential backoff
        }
      } else {
        await this.prisma.knowledgeBaseIngestionJob.update({
          where: { id: payload.jobId },
          data: {
            status:
              nextAttempt >= jobRow.maxAttempts
                ? KnowledgeBaseJobStatus.DEAD_LETTER
                : KnowledgeBaseJobStatus.FAILED,
            stage: 'FAILED',
            errorMessage: safeMsg,
            completedAt: new Date(),
          },
        });
      }
    }
  }

  private async recoverPendingDbJobs(): Promise<void> {
    if (!this.executor || this.shuttingDown || this.bullQueue) return;
    try {
      const stale = await this.prisma.knowledgeBaseIngestionJob.findMany({
        where: {
          status: { in: [KnowledgeBaseJobStatus.QUEUED, KnowledgeBaseJobStatus.RUNNING] },
        },
        take: 10,
      });
      for (const job of stale) {
        if (!job.versionId) continue;
        const ver = await this.prisma.knowledgeBaseDocumentVersion.findUnique({
          where: { id: job.versionId },
          include: { document: true },
        });
        if (!ver) continue;
        const lower = ver.fileName.toLowerCase();
        const kind: 'PDF' | 'DOCX' | 'TXT' = lower.endsWith('.pdf')
          ? 'PDF'
          : lower.endsWith('.docx')
            ? 'DOCX'
            : 'TXT';
        this.scheduleLocalExecution(
          {
            jobId: job.id,
            correlationId: job.correlationId,
            documentId: job.documentId,
            versionId: job.versionId,
            kind,
            isReplacementWhilePublished:
              ver.document.status === 'PUBLISHED' &&
              Boolean(ver.document.activeVersionId) &&
              ver.document.activeVersionId !== ver.id,
            jobType: job.jobType,
          },
          500,
        );
      }
    } catch {
      // ignore startup recovery errors
    }
  }

  async getQueueStats() {
    const [queued, running, completed, failed, deadLetter] = await Promise.all([
      this.prisma.knowledgeBaseIngestionJob.count({ where: { status: 'QUEUED' } }),
      this.prisma.knowledgeBaseIngestionJob.count({ where: { status: 'RUNNING' } }),
      this.prisma.knowledgeBaseIngestionJob.count({ where: { status: 'COMPLETED' } }),
      this.prisma.knowledgeBaseIngestionJob.count({ where: { status: 'FAILED' } }),
      this.prisma.knowledgeBaseIngestionJob.count({ where: { status: 'DEAD_LETTER' } }),
    ]);
    return {
      backend: this.getQueueBackend(),
      queued,
      running,
      completed,
      failed,
      deadLetter,
    };
  }
}
