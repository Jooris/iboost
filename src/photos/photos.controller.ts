import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile, StorageDisk, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import type { Request, Response } from 'express';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { MAX_PHOTO_BYTES, PHOTO_TYPES, photoFieldsSchema, type PhotoFields } from './photos.schemas.js';
import { PhotosPolicy } from './photos.policy.js';
import { PhotosService } from './photos.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('jobs/:jobId/photos')
export class PhotosController {
  constructor(
    private readonly photos: PhotosService,
    private readonly disk: StorageDisk,
  ) {}

  /**
   * Multipart upload: the image in `photo`, optionally `takenAt`, `lat` and `lng`. The file
   * streams straight to storage; its type is checked from its bytes (415 otherwise).
   */
  @Post()
  @Can(PhotosPolicy, 'change')
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: uploadToDisk({
        contentTypes: PHOTO_TYPES,
        // Stored under the job; never built from the client's file name.
        key: (file, req: Request) => {
          const jobId = String(req.params.jobId);
          if (!UUID.test(jobId)) throw new BadRequestException('Invalid job id');
          return `jobs/${jobId}/${randomUUID()}${file.extension}`;
        },
      }),
      limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 10 },
    }),
  )
  async add(
    @CurrentUser() actor: Actor,
    @Param('jobId', { schema: uuidSchema }) jobId: string,
    @UploadedFile() file: StoredUpload | undefined,
    @Body({ schema: photoFieldsSchema }) fields: PhotoFields,
  ) {
    if (!file) throw new BadRequestException('photo: a file is required');
    return this.photos.add(actor, jobId, file, fields);
  }

  /** The image itself, for whoever may see the job. */
  @Get(':photoId')
  @Can.Anyone()
  async get(
    @CurrentUser() actor: Actor,
    @Param('jobId', { schema: uuidSchema }) jobId: string,
    @Param('photoId', { schema: uuidSchema }) photoId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const photo = await this.photos.find(actor, jobId, photoId);
    // Photos never change: browsers may keep them, proxies may not (they are private).
    return serveFile(this.disk, photo.storageKey, { req, res, disposition: 'inline', cacheControl: 'private, max-age=31536000, immutable' });
  }

  @Delete(':photoId')
  @Can(PhotosPolicy, 'change')
  @HttpCode(204)
  remove(
    @CurrentUser() actor: Actor,
    @Param('jobId', { schema: uuidSchema }) jobId: string,
    @Param('photoId', { schema: uuidSchema }) photoId: string,
  ) {
    return this.photos.remove(actor, jobId, photoId);
  }
}
