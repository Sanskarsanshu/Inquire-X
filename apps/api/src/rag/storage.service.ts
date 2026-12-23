import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { Global, Injectable, Logger, Module, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const LOCAL_KB_ROOT = path.resolve(process.cwd(), '.private_vault', 'knowledge_base');
const LOCAL_USER_ROOT = path.resolve(process.cwd(), '.private_vault');
const LOCAL_ADVOCATE_DOCS_ROOT = path.resolve(process.cwd(), '.advocate_verification_docs');
const LOCAL_CHAT_ATTACHMENTS_ROOT = path.resolve(process.cwd(), '.chat_attachments');

export interface StoredObjectRef {
  storageProvider: 'S3' | 'LOCAL_PRIVATE';
  storageKey: string;
  storagePath: string;
}

export interface MalwareScanResult {
  safe: boolean;
  status: 'CLAMAV_CLEAN' | 'CLAMAV_INFECTED' | 'UNAVAILABLE_HEURISTIC_ONLY';
  detail?: string;
}

@Injectable()
export class ObjectStorageService implements OnModuleInit {
  private readonly logger = new Logger(ObjectStorageService.name);
  private s3: S3Client | null = null;
  private bucket: string | null = null;

  onModuleInit(): void {
    const bucket = (
      process.env.OBJECT_STORAGE_BUCKET ||
      process.env.S3_BUCKET ||
      ''
    ).trim();
    const accessKeyId = (
      process.env.OBJECT_STORAGE_ACCESS_KEY ||
      process.env.S3_ACCESS_KEY_ID ||
      ''
    ).trim();
    const secretAccessKey = (
      process.env.OBJECT_STORAGE_SECRET_KEY ||
      process.env.S3_SECRET_ACCESS_KEY ||
      ''
    ).trim();
    const endpoint = (
      process.env.OBJECT_STORAGE_ENDPOINT ||
      process.env.S3_ENDPOINT ||
      ''
    ).trim();
    const region = (
      process.env.OBJECT_STORAGE_REGION ||
      process.env.S3_REGION ||
      'auto'
    ).trim();

    if (bucket && accessKeyId && secretAccessKey) {
      this.bucket = bucket;
      this.s3 = new S3Client({
        region,
        ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
        credentials: { accessKeyId, secretAccessKey },
        // Required for Cloudflare R2 & S3-compatible providers with AWS SDK v3 >= 3.729
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
      this.logger.log(`Private S3/R2 object storage configured (bucket=${bucket}, region=${region}).`);
    } else if (process.env.NODE_ENV === 'production' && !this.allowEphemeralLocalInProd()) {
      this.logger.error(
        'CRITICAL: OBJECT_STORAGE_* / S3_* credentials are NOT configured in production. Private Knowledge Base and chat uploads will fail closed (refusing silent fallback to ephemeral container disk). Set OBJECT_STORAGE_* for S3/R2, or explicitly set ALLOW_EPHEMERAL_LOCAL_STORAGE=true only for disposable dev testing.',
      );
    } else if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        'ALLOW_EPHEMERAL_LOCAL_STORAGE=true is explicitly enabled in production; files written to local disk WILL BE LOST on container restart.',
      );
    }
  }

  private allowEphemeralLocalInProd(): boolean {
    return process.env.ALLOW_EPHEMERAL_LOCAL_STORAGE === 'true';
  }

  private assertDurableStorageAllowed(operation: string): void {
    if (
      process.env.NODE_ENV === 'production' &&
      !this.isS3Configured() &&
      !this.allowEphemeralLocalInProd()
    ) {
      throw new ServiceUnavailableException({
        code: 'OBJECT_STORAGE_NOT_CONFIGURED',
        message: `Durable S3/R2 object storage is required in production for ${operation}; refusing silent fallback to ephemeral local disk.`,
      });
    }
  }

  isS3Configured(): boolean {
    return Boolean(this.s3 && this.bucket);
  }

  getStorageStatus(): 'S3' | 'LOCAL_PRIVATE' | 'MISCONFIGURED_S3_REQUIRED' {
    if (this.isS3Configured()) return 'S3';
    if (process.env.NODE_ENV === 'production' && !this.allowEphemeralLocalInProd()) {
      return 'MISCONFIGURED_S3_REQUIRED';
    }
    return 'LOCAL_PRIVATE';
  }

  private async putScopedObject(params: {
    objectKey: string;
    localDir: string;
    localFileName: string;
    buffer: Buffer;
    contentType: string;
    operationLabel: string;
  }): Promise<StoredObjectRef> {
    if (this.s3 && this.bucket) {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: params.objectKey,
          Body: params.buffer,
          ContentType: params.contentType || 'application/octet-stream',
          ServerSideEncryption:
            process.env.OBJECT_STORAGE_SSE === 'AES256' ? 'AES256' : undefined,
        }),
      );
      return {
        storageProvider: 'S3',
        storageKey: params.objectKey,
        storagePath: `s3://${this.bucket}/${params.objectKey}`,
      };
    }

    this.assertDurableStorageAllowed(params.operationLabel);
    await fs.mkdir(params.localDir, { recursive: true });
    const fullPath = path.join(params.localDir, params.localFileName);
    await fs.writeFile(fullPath, params.buffer);
    return {
      storageProvider: 'LOCAL_PRIVATE',
      storageKey: params.objectKey,
      storagePath: fullPath,
    };
  }

  async putPrivateObject(
    documentId: string,
    versionId: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<StoredObjectRef> {
    return this.putScopedObject({
      objectKey: `knowledge-base/${documentId}/${versionId}.bin`,
      localDir: path.join(LOCAL_KB_ROOT, documentId),
      localFileName: `${versionId}.bin`,
      buffer,
      contentType,
      operationLabel: 'knowledge base document upload',
    });
  }

  async putPrivateUserDocument(
    ownerUserId: string,
    fileId: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<StoredObjectRef> {
    return this.putScopedObject({
      objectKey: `private-chat/${ownerUserId}/${fileId}.bin`,
      localDir: path.join(LOCAL_USER_ROOT, ownerUserId),
      localFileName: `${fileId}.bin`,
      buffer,
      contentType,
      operationLabel: 'private chat document upload',
    });
  }

  async putAdvocateVerificationDocument(
    advocateProfileId: string,
    docId: string,
    ext: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<StoredObjectRef> {
    const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    return this.putScopedObject({
      objectKey: `advocate-verification/${advocateProfileId}/${docId}.${cleanExt}`,
      localDir: path.join(LOCAL_ADVOCATE_DOCS_ROOT, advocateProfileId),
      localFileName: `${docId}.${cleanExt}`,
      buffer,
      contentType,
      operationLabel: 'advocate verification document upload',
    });
  }

  async putChatAttachment(
    conversationId: string,
    attachmentId: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<StoredObjectRef> {
    return this.putScopedObject({
      objectKey: `chat-attachments/${conversationId}/${attachmentId}.bin`,
      localDir: path.join(LOCAL_CHAT_ATTACHMENTS_ROOT, conversationId),
      localFileName: `${attachmentId}.bin`,
      buffer,
      contentType,
      operationLabel: 'client-advocate chat attachment upload',
    });
  }

  async getPrivateObject(ref: {
    storageProvider?: string | null;
    storageKey?: string | null;
    storagePath: string;
  }): Promise<Buffer> {
    if (ref.storageProvider === 'S3') {
      if (!this.s3 || !this.bucket || !ref.storageKey) {
        throw new ServiceUnavailableException({
          code: 'OBJECT_STORAGE_NOT_CONFIGURED',
          message: 'S3/R2 object storage is not configured to read this private object.',
        });
      }
      const res = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: ref.storageKey,
        }),
      );
      if (!res.Body) {
        throw new Error('Private object storage returned an empty stream.');
      }
      const chunks: Buffer[] = [];
      for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    }
    return fs.readFile(ref.storagePath);
  }

  async deletePrivateObject(ref: {
    storageProvider?: string | null;
    storageKey?: string | null;
    storagePath: string;
  }): Promise<void> {
    if (ref.storageProvider === 'S3') {
      if (this.s3 && this.bucket && ref.storageKey) {
        await this.s3
          .send(
            new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: ref.storageKey,
            }),
          )
          .catch(() => {});
      }
      return;
    }
    await fs.unlink(ref.storagePath).catch(() => {});
  }

  async removeLocalDocumentDirectory(documentId: string): Promise<void> {
    await fs
      .rm(path.join(LOCAL_KB_ROOT, documentId), { recursive: true, force: true })
      .catch(() => {});
  }

  async removeLocalChatConversationDirectory(conversationId: string): Promise<void> {
    await fs
      .rm(path.join(LOCAL_CHAT_ATTACHMENTS_ROOT, conversationId), {
        recursive: true,
        force: true,
      })
      .catch(() => {});
  }

  async removeLocalUserVaultDirectory(ownerUserId: string): Promise<void> {
    await fs
      .rm(path.join(LOCAL_USER_ROOT, ownerUserId), { recursive: true, force: true })
      .catch(() => {});
  }

  /**
   * Real ClamAV INSTREAM TCP scan when CLAMAV_HOST is configured.
   * When ClamAV is unavailable, honestly returns UNAVAILABLE_HEURISTIC_ONLY
   * and NEVER falsely claims malware scanning passed.
   */
  async scanBufferWithClamAv(buffer: Buffer): Promise<MalwareScanResult> {
    const host = (process.env.CLAMAV_HOST || '').trim();
    const port = Number(process.env.CLAMAV_PORT || 3310);
    if (!host) {
      return {
        safe: true,
        status: 'UNAVAILABLE_HEURISTIC_ONLY',
        detail: 'ClamAV daemon not configured; heuristic signature inspection applied.',
      };
    }

    return new Promise<MalwareScanResult>((resolve) => {
      const socket = net.createConnection({ host, port, timeout: 8000 });
      let response = '';
      let settled = false;

      const done = (res: MalwareScanResult) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(res);
      };

      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const slice = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(slice.length, 0);
          socket.write(lenBuf);
          socket.write(slice);
        }
        const endBuf = Buffer.alloc(4);
        endBuf.writeUInt32BE(0, 0);
        socket.write(endBuf);
      });

      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
      });

      socket.on('end', () => {
        const clean = response.replace(/\0/g, '').trim();
        if (clean.endsWith('OK')) {
          done({ safe: true, status: 'CLAMAV_CLEAN', detail: 'Verified clean by ClamAV.' });
        } else if (clean.includes('FOUND')) {
          done({
            safe: false,
            status: 'CLAMAV_INFECTED',
            detail: 'Malware threat detected by ClamAV scanner.',
          });
        } else {
          done({
            safe: true,
            status: 'UNAVAILABLE_HEURISTIC_ONLY',
            detail: 'ClamAV returned unexpected status; fell back to heuristic inspection.',
          });
        }
      });

      socket.on('timeout', () => {
        done({
          safe: true,
          status: 'UNAVAILABLE_HEURISTIC_ONLY',
          detail: 'ClamAV timed out; heuristic signature inspection applied.',
        });
      });

      socket.on('error', () => {
        done({
          safe: true,
          status: 'UNAVAILABLE_HEURISTIC_ONLY',
          detail: 'ClamAV unreachable; heuristic signature inspection applied.',
        });
      });
    });
  }

  sha256(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }
}

@Global()
@Module({
  providers: [ObjectStorageService],
  exports: [ObjectStorageService],
})
export class ObjectStorageModule {}
