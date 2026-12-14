import { BadRequestException, Controller, Get, HttpCode, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import type { Actor } from '../auth/actor.js';
import { TRANSFER_SECTION_NAMES, type TransferSectionName } from './sections.js';
import { TransferPolicy } from './transfer.policy.js';
import { TransferService } from './transfer.service.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const sectionSchema = z.enum(TRANSFER_SECTION_NAMES as [TransferSectionName, ...TransferSectionName[]]);
const importQuerySchema = z.strictObject({ dryRun: z.stringbool().default(false) });

/** Download (GET) and upload (POST) of an admin screen's data as a JSON file. */
@Controller('transfer')
@Can(TransferPolicy, 'use')
export class TransferController {
  constructor(private readonly transfer: TransferService) {}

  @Get(':section')
  async export(
    @CurrentUser() actor: Actor,
    @Param('section', { schema: sectionSchema }) section: TransferSectionName,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.transfer.export(actor, section);
    res.setHeader('Content-Disposition', `attachment; filename="immoboost-${section}-${file.exportedAt.slice(0, 10)}.json"`);
    return file;
  }

  /** Multipart: the JSON file in `file`. With ?dryRun=true nothing is saved: the answer says what would change. */
  @Post(':section')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 } }))
  import(
    @CurrentUser() actor: Actor,
    @Param('section', { schema: sectionSchema }) section: TransferSectionName,
    @Query({ schema: importQuerySchema }) query: z.infer<typeof importQuerySchema>,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    if (!file) throw new BadRequestException('file: a JSON file is required');
    let json: unknown;
    try {
      json = JSON.parse(file.buffer.toString('utf8').replace(/^﻿/, ''));
    } catch {
      throw new BadRequestException('file: not valid JSON');
    }
    return this.transfer.import(actor, section, json, query.dryRun);
  }
}
