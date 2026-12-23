import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

/**
 * Process-wide upload memory & concurrency safeguard designed for Render Free (512 MB RAM).
 * - Rejects requests whose declared Content-Length exceeds the in-flight byte budget (HTTP 413)
 *   before Multer allocates memory.
 * - Rejects excess simultaneous uploads with HTTP 503 + Retry-After: 5.
 * - Uses conservative reservation for chunked/missing Content-Length requests; Multer's
 *   `limits.fileSize` enforces the exact streamed byte cap regardless of spoofed headers.
 * - Enforces a bounded request timeout so stalled uploads cannot pin buffers indefinitely.
 * - Releases reservations once on every completion, error, or premature client disconnect
 *   (`res.close` / `req.aborted` / RxJS `finalize`) and safely zeros the original Multer buffer
 *   in place after the handler finishes.
 */
@Injectable()
export class UploadMemoryGuardInterceptor implements NestInterceptor {
  private static activeUploads = 0;
  private static inFlightBytes = 0;

  static getStats() {
    return {
      activeUploads: UploadMemoryGuardInterceptor.activeUploads,
      inFlightBytes: UploadMemoryGuardInterceptor.inFlightBytes,
    };
  }

  private getMaxConcurrent(): number {
    const fallback = process.env.NODE_ENV === 'production' ? 2 : 4;
    return Math.max(1, Number(process.env.MAX_CONCURRENT_UPLOADS || fallback));
  }

  private getMaxInFlightBytes(): number {
    const fallback =
      process.env.NODE_ENV === 'production' ? 20 * 1024 * 1024 : 40 * 1024 * 1024;
    return Math.max(5 * 1024 * 1024, Number(process.env.MAX_INFLIGHT_UPLOAD_BYTES || fallback));
  }

  private getUploadTimeoutMs(): number {
    return Math.max(10_000, Number(process.env.UPLOAD_TIMEOUT_MS || 45_000));
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { file?: Express.Multer.File }>();
    const res = http.getResponse<Response>();

    const maxConcurrent = this.getMaxConcurrent();
    const maxBytes = this.getMaxInFlightBytes();
    const rawHeader = req.headers['content-length'];
    const parsedLen = rawHeader !== undefined ? Number(rawHeader) : NaN;

    // Reject explicitly oversized payloads before Multer buffers anything
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new PayloadTooLargeException({
        code: 'UPLOAD_PAYLOAD_TOO_LARGE',
        message: `Upload exceeds the server's ${Math.round(maxBytes / (1024 * 1024))} MB maximum memory budget.`,
      });
    }

    // For missing/chunked or misleadingly small Content-Length, reserve a conservative share
    const fallbackShare = Math.min(10 * 1024 * 1024, Math.floor(maxBytes / maxConcurrent));
    const reservedBytes =
      Number.isFinite(parsedLen) && parsedLen > 0
        ? Math.max(parsedLen, Math.min(1024 * 1024, fallbackShare))
        : fallbackShare;

    if (
      UploadMemoryGuardInterceptor.activeUploads >= maxConcurrent ||
      UploadMemoryGuardInterceptor.inFlightBytes + reservedBytes > maxBytes
    ) {
      res.setHeader('Retry-After', '5');
      throw new ServiceUnavailableException({
        code: 'UPLOAD_BUSY',
        message:
          'Another document upload is currently being processed. Please retry in a few seconds.',
      });
    }

    UploadMemoryGuardInterceptor.activeUploads += 1;
    UploadMemoryGuardInterceptor.inFlightBytes += reservedBytes;

    // Enforce bounded upload socket timeout so stalled connections do not hold buffers
    if (typeof req.setTimeout === 'function') {
      req.setTimeout(this.getUploadTimeoutMs());
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      UploadMemoryGuardInterceptor.activeUploads = Math.max(
        0,
        UploadMemoryGuardInterceptor.activeUploads - 1,
      );
      UploadMemoryGuardInterceptor.inFlightBytes = Math.max(
        0,
        UploadMemoryGuardInterceptor.inFlightBytes - reservedBytes,
      );
      // Zero the original Multer buffer bytes in place, then release reference for GC
      if (req.file && Buffer.isBuffer(req.file.buffer)) {
        if (req.file.buffer.byteLength > 0) {
          req.file.buffer.fill(0);
        }
        req.file.buffer = Buffer.alloc(0);
      }
    };

    // Listen to response close (fires on completion OR client disconnect) and request abort,
    // NOT req.close (which fires early as soon as the request body finishes streaming).
    if (typeof res.once === 'function') {
      res.once('close', release);
    }
    if (typeof req.once === 'function') {
      req.once('aborted', release);
    }

    return next.handle().pipe(
      finalize(() => {
        if (typeof res.removeListener === 'function') {
          res.removeListener('close', release);
        }
        if (typeof req.removeListener === 'function') {
          req.removeListener('aborted', release);
        }
        release();
      }),
    );
  }
}
