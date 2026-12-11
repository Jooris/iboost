import { Module } from '@nestjs/common';
import { CommentsController } from './comments.controller.js';
import { CommentsPolicy } from './comments.policy.js';
import { CommentsService } from './comments.service.js';

/** ImmoBoost's internal comments on projects and jobs, with the full log. */
@Module({
  controllers: [CommentsController],
  providers: [CommentsService, CommentsPolicy],
})
export class CommentsModule {}
