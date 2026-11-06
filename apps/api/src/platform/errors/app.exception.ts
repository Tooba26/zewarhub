import { HttpException } from '@nestjs/common';
import type { ErrorCode, FieldError } from '@zewarhub/contracts';

/** A deliberate, client-safe failure. Its message is shown to the caller. */
export class AppException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    status: number,
    readonly title: string,
    readonly detail?: string,
    readonly fieldErrors?: FieldError[],
  ) {
    super(title, status);
  }
}
