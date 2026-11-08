import { Inject } from '@nestjs/common';

/** Kept apart from the module, so files the module imports can use it without a cycle. */
export const AUTH = Symbol('AUTH');
export const InjectAuth = () => Inject(AUTH);
