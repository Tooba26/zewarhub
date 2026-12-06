import { Module } from '@nestjs/common';
import { StyleProfileController } from './style-profile.controller.js';
import { StyleProfileService } from './style-profile.service.js';

/** Style profiles in the API: reading, correcting and asking for a fresh draft. */
@Module({
  controllers: [StyleProfileController],
  providers: [StyleProfileService],
})
export class StyleModule {}
