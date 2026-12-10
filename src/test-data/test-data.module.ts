import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { TestDataController } from './test-data.controller.js';
import { TestDataPolicy } from './test-data.policy.js';
import { TestDataService } from './test-data.service.js';

/** TEMPORARY: generates test projects (TEST_DATA_ENABLED=true). Remove this module when no longer needed. */
@Module({ imports: [ProjectsModule, CatalogModule], controllers: [TestDataController], providers: [TestDataService, TestDataPolicy] })
export class TestDataModule {}
