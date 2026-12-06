import { Module } from '@nestjs/common';
import { ConfigListsService } from './config-lists.service.js';
import { ConfigController } from './config.controller.js';
import { ConfigPolicy } from './config.policy.js';
import { SystemConfigService } from './system-config.service.js';

/** Admin management of lists, status transitions, public holidays and settings. */
@Module({
  controllers: [ConfigController],
  providers: [ConfigListsService, SystemConfigService, ConfigPolicy],
})
export class AppConfigModule {}
