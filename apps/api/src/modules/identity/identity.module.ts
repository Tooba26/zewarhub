import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { MeController } from './me.controller.js';

@Module({ imports: [CustomersModule], controllers: [MeController] })
export class IdentityModule {}
