import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile, StorageDisk, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import type { Request, Response } from 'express';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { BillboardsPolicy } from './billboards.policy.js';
import {
  createBillboardSchema,
  listBillboardsSchema,
  matchingBillboardsSchema,
  MAX_PICTURE_BYTES,
  PICTURE_TYPES,
  updateBillboardSchema,
  type CreateBillboard,
  type ListBillboards,
  type MatchingBillboards,
  type UpdateBillboard,
} from './billboards.schemas.js';
import { BillboardsService } from './billboards.service.js';

@Controller()
export class BillboardsController {
  constructor(
    private readonly billboards: BillboardsService,
    private readonly disk: StorageDisk,
  ) {}

  @Get('billboards')
  @Can(BillboardsPolicy, 'read')
  list(@Query({ schema: listBillboardsSchema }) query: ListBillboards) {
    return this.billboards.list(query);
  }

  /** The billboards a new advertisement on a project may use. */
  @Get('billboards/matching')
  @Can(BillboardsPolicy, 'use')
  matching(@CurrentUser() actor: Actor, @Query({ schema: matchingBillboardsSchema }) query: MatchingBillboards) {
    return this.billboards.matching(actor, query);
  }

  @Get('billboards/:id')
  @Can(BillboardsPolicy, 'read')
  get(@Param('id', { schema: uuidSchema }) id: string) {
    return this.billboards.get(id);
  }

  @Post('billboards')
  @Can(BillboardsPolicy, 'manage')
  create(@Body({ schema: createBillboardSchema }) body: CreateBillboard) {
    return this.billboards.create(body);
  }

  @Patch('billboards/:id')
  @Can(BillboardsPolicy, 'manage')
  update(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateBillboardSchema }) body: UpdateBillboard) {
    return this.billboards.update(id, body);
  }

  /** Only when no job uses it (409 otherwise: make it inactive instead). */
  @Delete('billboards/:id')
  @Can(BillboardsPolicy, 'manage')
  @HttpCode(204)
  remove(@Param('id', { schema: uuidSchema }) id: string) {
    return this.billboards.remove(id);
  }

  /** Multipart upload of the picture in `picture`; its type is checked from its bytes (415 otherwise). */
  @Post('billboards/:id/picture')
  @HttpCode(200)
  @Can(BillboardsPolicy, 'manage')
  @UseInterceptors(
    FileInterceptor('picture', {
      storage: uploadToDisk({
        contentTypes: PICTURE_TYPES,
        // Never built from the client's file name.
        key: (file) => `billboards/${randomUUID()}${file.extension}`,
      }),
      limits: { fileSize: MAX_PICTURE_BYTES, files: 1, fields: 2 },
    }),
  )
  setPicture(@Param('id', { schema: uuidSchema }) id: string, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) throw new BadRequestException('picture: a file is required');
    return this.billboards.setPicture(id, file);
  }

  @Get('billboards/:id/picture')
  @Can(BillboardsPolicy, 'use')
  async picture(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const key = await this.billboards.pictureOf(actor, id);
    // A new picture gets a new key and URL (?v=): this one never changes.
    return serveFile(this.disk, key, { req, res, disposition: 'inline', cacheControl: 'private, max-age=31536000, immutable' });
  }

  /** The billboards to bring for a day plan, and per job. */
  @Get('day-plans/:id/billboards')
  @Can(BillboardsPolicy, 'dayPlan')
  forDayPlan(@CurrentUser() actor: Actor, @Param('id', { schema: uuidSchema }) id: string) {
    return this.billboards.forDayPlan(actor, id);
  }
}
