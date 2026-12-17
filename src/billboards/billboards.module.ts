import { Module } from '@nestjs/common';
import { BillboardsController } from './billboards.controller.js';
import { BillboardsPolicy } from './billboards.policy.js';
import { BillboardsService } from './billboards.service.js';

@Module({ controllers: [BillboardsController], providers: [BillboardsService, BillboardsPolicy] })
export class BillboardsModule {}
