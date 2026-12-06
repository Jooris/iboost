import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { validate } from '../common/validate.js';
import { createSchema, configListNameSchema, updateSchema, type ConfigListName } from './config-lists.js';
import { ConfigListsService } from './config-lists.service.js';
import { ConfigPolicy } from './config.policy.js';
import {
  holidaySchema,
  isoDateSchema,
  settingValueSchema,
  transitionSchema,
  transitionUpdateSchema,
  uuidSchema,
  type HolidayInput,
  type TransitionInput,
  type TransitionUpdate,
} from './config.schemas.js';
import { SystemConfigService } from './system-config.service.js';

@Controller('config')
export class ConfigController {
  constructor(
    private readonly lists: ConfigListsService,
    private readonly config: SystemConfigService,
  ) {}

  /** Everything the app needs at start-up: lists, transitions, holidays, settings. */
  @Get()
  @Can(ConfigPolicy, 'read')
  async all() {
    const [lists, jobStatusTransitions, publicHolidays, settings] = await Promise.all([
      this.lists.all(),
      this.config.transitions(),
      this.config.holidays(),
      this.config.settings(),
    ]);
    return { lists, jobStatusTransitions, publicHolidays, settings };
  }

  // ---------------------------------------------------------------- lists

  @Get('lists/:list')
  @Can(ConfigPolicy, 'read')
  list(@Param('list', { schema: configListNameSchema }) list: ConfigListName) {
    return this.lists.list(list);
  }

  @Post('lists/:list')
  @Can(ConfigPolicy, 'manage')
  create(@Param('list', { schema: configListNameSchema }) list: ConfigListName, @Body() body: unknown) {
    return this.lists.create(list, validate(createSchema(list), body));
  }

  @Patch('lists/:list/:id')
  @Can(ConfigPolicy, 'manage')
  update(
    @Param('list', { schema: configListNameSchema }) list: ConfigListName,
    @Param('id', { schema: uuidSchema }) id: string,
    @Body() body: unknown,
  ) {
    return this.lists.update(list, id, validate(updateSchema(list), body));
  }

  @Delete('lists/:list/:id')
  @Can(ConfigPolicy, 'manage')
  @HttpCode(204)
  remove(
    @Param('list', { schema: configListNameSchema }) list: ConfigListName,
    @Param('id', { schema: uuidSchema }) id: string,
  ) {
    return this.lists.remove(list, id);
  }

  // ---------------------------------------------------------------- job status transitions

  @Get('job-status-transitions')
  @Can(ConfigPolicy, 'read')
  transitions() {
    return this.config.transitions();
  }

  @Post('job-status-transitions')
  @Can(ConfigPolicy, 'manage')
  createTransition(@Body({ schema: transitionSchema }) body: TransitionInput) {
    return this.config.createTransition(body);
  }

  @Patch('job-status-transitions/:id')
  @Can(ConfigPolicy, 'manage')
  updateTransition(
    @Param('id', { schema: uuidSchema }) id: string,
    @Body({ schema: transitionUpdateSchema }) body: TransitionUpdate,
  ) {
    return this.config.updateTransition(id, body);
  }

  @Delete('job-status-transitions/:id')
  @Can(ConfigPolicy, 'manage')
  @HttpCode(204)
  deleteTransition(@Param('id', { schema: uuidSchema }) id: string) {
    return this.config.deleteTransition(id);
  }

  // ---------------------------------------------------------------- public holidays

  @Get('public-holidays')
  @Can(ConfigPolicy, 'read')
  holidays() {
    return this.config.holidays();
  }

  @Put('public-holidays/:date')
  @Can(ConfigPolicy, 'manage')
  putHoliday(@Param('date', { schema: isoDateSchema }) date: string, @Body({ schema: holidaySchema }) body: HolidayInput) {
    return this.config.putHoliday(date, body);
  }

  @Delete('public-holidays/:date')
  @Can(ConfigPolicy, 'manage')
  @HttpCode(204)
  deleteHoliday(@Param('date', { schema: isoDateSchema }) date: string) {
    return this.config.deleteHoliday(date);
  }

  // ---------------------------------------------------------------- settings

  @Get('settings')
  @Can(ConfigPolicy, 'read')
  settings() {
    return this.config.settings();
  }

  @Put('settings/:key')
  @Can(ConfigPolicy, 'manage')
  putSetting(@Param('key') key: string, @Body({ schema: settingValueSchema }) body: { value: unknown }) {
    return this.config.putSetting(key, body.value);
  }
}
