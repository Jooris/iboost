import { Module } from '@nestjs/common';
import { CompaniesController } from './companies.controller.js';
import { CompaniesPolicy } from './companies.policy.js';
import { CompaniesService } from './companies.service.js';

@Module({ controllers: [CompaniesController], providers: [CompaniesService, CompaniesPolicy] })
export class CompaniesModule {}
