import { Module } from '@nestjs/common';
import { AppealsService } from './appeals.service.js';
import {
  AdminAppealsController,
  AppealsController,
  ApplicationsController,
  ReviewController,
} from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';
import { ReviewService } from './review.service.js';
import { StoreWorkflow } from './workflow.js';

@Module({
  controllers: [
    ApplicationsController,
    ReviewController,
    AppealsController,
    AdminAppealsController,
  ],
  providers: [ApplicationsService, ReviewService, StoreWorkflow, AppealsService],
})
export class ApplicationsModule {}
