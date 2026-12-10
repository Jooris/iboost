import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller.js';
import { CatalogPolicy } from './catalog.policy.js';
import { ItemsService } from './items.service.js';
import { MethodsService } from './methods.service.js';

@Module({ controllers: [CatalogController], providers: [ItemsService, MethodsService, CatalogPolicy], exports: [MethodsService] })
export class CatalogModule {}
