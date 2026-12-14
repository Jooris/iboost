import { Module } from '@nestjs/common';
import { StockModule } from '../stock/stock.module.js';
import { TransferController } from './transfer.controller.js';
import { TransferPolicy } from './transfer.policy.js';
import { TransferService } from './transfer.service.js';

/** Download and upload of the admin screens' data as JSON files. */
@Module({
  imports: [StockModule],
  controllers: [TransferController],
  providers: [TransferService, TransferPolicy],
})
export class TransferModule {}
