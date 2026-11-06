import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { PROBLEM_CONTENT_TYPE } from '@zewarhub/contracts';
import type { Request, Response } from 'express';
import { toProblem } from './problem.js';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: string }>();
    const response = http.getResponse<Response>();

    const problem = toProblem(exception, {
      instance: request.originalUrl.split('?')[0] ?? '',
      ...(request.id ? { requestId: request.id } : {}),
    });

    if (problem.status === 503) {
      // Expected during outages. The readiness service has already logged the cause.
      this.logger.warn({ requestId: problem.requestId, checks: problem.checks }, 'Not ready');
    } else if (problem.status >= 500) {
      this.logger.error(
        { err: exception, requestId: problem.requestId, code: problem.code },
        'Request failed',
      );
    }

    response.status(problem.status).type(PROBLEM_CONTENT_TYPE).send(JSON.stringify(problem));
  }
}
