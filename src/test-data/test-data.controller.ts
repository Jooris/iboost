import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { generateTestDataSchema, type GenerateTestData } from './test-data.schemas.js';
import { TestDataPolicy } from './test-data.policy.js';
import { TestDataService } from './test-data.service.js';

/** TEMPORARY: test data for the planning. See TestDataService. */
@Controller('test-data')
export class TestDataController {
  constructor(private readonly testData: TestDataService) {}

  /** Whether the feature is switched on (TEST_DATA_ENABLED), so the web app shows its menu entry. */
  @Get()
  @Can(TestDataPolicy, 'generate')
  status(): { enabled: boolean } {
    return { enabled: this.testData.enabled };
  }

  /** Random projects with advertisements; their installation jobs are planning work. 404 when switched off. */
  @Post('projects')
  @Can(TestDataPolicy, 'generate')
  generate(@CurrentUser() actor: Actor, @Body({ schema: generateTestDataSchema }) body: GenerateTestData) {
    return this.testData.generate(actor, body);
  }
}
