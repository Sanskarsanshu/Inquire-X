import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { CSRF_COOKIE } from './cookies.util';
import { timingSafeEqualStr } from './crypto.util';

export interface RequestWithMeta extends Request {
  requestId?: string;
}

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RequestWithMeta, res: Response, next: NextFunction) {
    const incoming = req.header('x-request-id');
    const valid = incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming);
    const requestId = valid ? incoming : `req_${crypto.randomBytes(8).toString('hex')}`;
    req.requestId = requestId;
    res.setHeader('X-Request-ID', requestId);
    next();
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/verify-email',
  '/api/v1/auth/admin/mfa/verify',
  '/api/v1/auth/refresh',
]);

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(req: RequestWithMeta, res: Response, next: NextFunction) {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const allowedOrigins = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const origin = req.header('origin');
    if (origin && !allowedOrigins.includes(origin)) {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN_ORIGIN',
          message: 'Request origin is not permitted.',
          details: [],
          requestId: req.requestId ?? 'unknown',
        },
      });
      return;
    }

    const fullPath = req.originalUrl.split('?')[0];
    if (CSRF_EXEMPT.has(fullPath)) {
      next();
      return;
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE];
    const headerToken = req.header('x-csrf-token');
    if (
      !cookieToken ||
      !headerToken ||
      typeof cookieToken !== 'string' ||
      !timingSafeEqualStr(cookieToken, headerToken)
    ) {
      res.status(403).json({
        success: false,
        error: {
          code: 'CSRF_INVALID',
          message: 'Missing or invalid CSRF token.',
          details: [],
          requestId: req.requestId ?? 'unknown',
        },
      });
      return;
    }

    next();
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithMeta>();
    const requestId = req.requestId ?? 'unknown';

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      let code = 'REQUEST_ERROR';
      let message = exception.message;
      let details: unknown[] = [];

      if (typeof body === 'object' && body !== null) {
        const b = body as Record<string, unknown>;
        if (typeof b.code === 'string') code = b.code;
        else if (status === 401) code = 'AUTHENTICATION_REQUIRED';
        else if (status === 403) code = 'PERMISSION_DENIED';
        else if (status === 404) code = 'RESOURCE_NOT_FOUND';
        else if (status === 409) code = 'DUPLICATE_RESOURCE';
        else if (status === 422 || status === 400) code = 'VALIDATION_ERROR';
        else if (status === 429) code = 'RATE_LIMIT_EXCEEDED';

        if (Array.isArray(b.message)) {
          message = 'One or more fields are invalid.';
          details = b.message;
        } else if (typeof b.message === 'string') {
          message = b.message;
        }
      }

      res.status(status).json({
        success: false,
        error: { code, message, details, requestId },
      });
      return;
    }

    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
        details: [],
        requestId,
      },
    });
  }
}
