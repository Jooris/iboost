import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { uuidSchema } from '../config/config.schemas.js';
import { createPriceSchema, updatePriceSchema, type CreatePrice, type UpdatePrice } from './price-list.schemas.js';
import { PriceListService } from './price-list.service.js';
import { PricingPolicy } from './pricing.policy.js';

@Controller('price-list')
@Can(PricingPolicy, 'manage')
export class PriceListController {
  constructor(private readonly prices: PriceListService) {}

  @Get()
  list() {
    return this.prices.list();
  }

  @Post()
  create(@Body({ schema: createPriceSchema }) body: CreatePrice) {
    return this.prices.create(body);
  }

  @Patch(':id')
  update(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updatePriceSchema }) body: UpdatePrice) {
    return this.prices.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', { schema: uuidSchema }) id: string) {
    return this.prices.remove(id);
  }
}
