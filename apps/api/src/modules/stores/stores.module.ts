import { Module } from '@nestjs/common';
import { InvitationsController, StoresController } from './stores.controller.js';
import { StoresService } from './stores.service.js';

@Module({ controllers: [StoresController, InvitationsController], providers: [StoresService] })
export class StoresModule {}
