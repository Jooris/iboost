import { Module } from '@nestjs/common';
import { PriceListController } from './price-list.controller.js';
import { PriceListService } from './price-list.service.js';
import { PricingPolicy } from './pricing.policy.js';
import { PricingService } from './pricing.service.js';

/** The price list, and what a job costs. Invoicing, jobs and projects use PricingService. */
@Module({
  controllers: [PriceListController],
  providers: [PriceListService, PricingService, PricingPolicy],
  exports: [PricingService, PricingPolicy],
})
export class PricingModule {}
