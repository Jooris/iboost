import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { CommentsPolicy } from './comments.policy.js';
import { commentSchema, type CommentInput } from './comments.schemas.js';
import { CommentsService } from './comments.service.js';

/** ImmoBoost's internal comments, each answer the whole log (comments and status steps), oldest first. */
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get('jobs/:id/log')
  @Can(CommentsPolicy, 'job')
  jobLog(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.comments.jobLog(actor, id);
  }

  @Post('jobs/:id/comments')
  @Can(CommentsPolicy, 'job')
  addToJob(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: commentSchema }) body: CommentInput) {
    return this.comments.addToJob(actor, id, body);
  }

  @Get('projects/:id/log')
  @Can(CommentsPolicy, 'project')
  projectLog(@Param('id', { schema: uuidSchema }) id: string) {
    return this.comments.projectLog(id);
  }

  @Post('projects/:id/comments')
  @Can(CommentsPolicy, 'project')
  addToProject(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Body({ schema: commentSchema }) body: CommentInput) {
    return this.comments.addToProject(actor, id, body);
  }
}
