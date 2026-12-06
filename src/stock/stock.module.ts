import { Module } from '@nestjs/common';
import { FleetService } from './fleet.service.js';
import { StockController } from './stock.controller.js';
import { StockPolicy } from './stock.policy.js';
import { StockService } from './stock.service.js';

@Module({
  controllers: [StockController],
  providers: [StockService, FleetService, StockPolicy],
  exports: [StockService],
})
export class StockModule {}
