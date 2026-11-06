import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { problemDetailsSchema } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { AppException } from './app.exception.js';
import { toProblem } from './problem.js';

const ctx = { instance: '/v1/x', requestId: 'req-1' };

describe('toProblem', () => {
  it('produces documents that satisfy the shared contract', () => {
    const errors = [
      new NotFoundException(),
      new ForbiddenException('secret reason'),
      new BadRequestException(['email: Invalid email']),
      new Error('boom'),
      'not even an error',
    ];
    for (const error of errors) {
      expect(() => problemDetailsSchema.parse(toProblem(error, ctx))).not.toThrow();
    }
  });

  it('maps validation messages to field errors', () => {
    const problem = toProblem(
      new BadRequestException(['profile.email: Invalid email', 'Required']),
      ctx,
    );
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.errors).toEqual([
      { path: 'profile.email', message: 'Invalid email' },
      { path: '', message: 'Required' },
    ]);
  });

  it('hides the message of unknown errors', () => {
    const problem = toProblem(new Error('password=hunter2 at db.internal'), ctx);
    expect(problem.status).toBe(500);
    expect(problem.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(problem)).not.toContain('hunter2');
  });

  it('hides the message of 500 HttpExceptions', () => {
    const problem = toProblem(new InternalServerErrorException('db.internal failed'), ctx);
    expect(JSON.stringify(problem)).not.toContain('db.internal');
  });

  it('does not repeat framework messages for 4xx errors', () => {
    const problem = toProblem(new ForbiddenException('store 42 belongs to someone else'), ctx);
    expect(problem.code).toBe('FORBIDDEN');
    expect(JSON.stringify(problem)).not.toContain('store 42');
  });

  it('passes through deliberate AppException details', () => {
    const problem = toProblem(
      new AppException('CONFLICT', 409, 'SKU already exists', 'Choose another SKU', [
        { path: 'sku', message: 'Taken' },
      ]),
      ctx,
    );
    expect(problem).toMatchObject({
      status: 409,
      code: 'CONFLICT',
      title: 'SKU already exists',
      detail: 'Choose another SKU',
      errors: [{ path: 'sku', message: 'Taken' }],
    });
  });

  it('reports dependency status names but not their error text', () => {
    const problem = toProblem(
      new ServiceUnavailableException({
        details: { database: { status: 'down', message: 'password=hunter2' } },
      }),
      ctx,
    );
    expect(problem.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(problem.checks).toEqual({ database: { status: 'down' } });
    expect(JSON.stringify(problem)).not.toContain('hunter2');
  });

  it('carries request context', () => {
    expect(toProblem(new NotFoundException(), ctx)).toMatchObject(ctx);
  });
});
