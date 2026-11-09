import { Module } from '@nestjs/common';
import { ApplicationsController, ReviewController } from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';
import { ReviewService } from './review.service.js';
import { StoreWorkflow } from './workflow.js';

@Module({
  controllers: [ApplicationsController, ReviewController],
  providers: [ApplicationsService, ReviewService, StoreWorkflow],
})
export class ApplicationsModule {}
