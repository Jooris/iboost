import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Actor } from '../auth/actor.js';
import { uuidSchema } from '../config/config.schemas.js';
import { FleetService } from './fleet.service.js';
import { StockPolicy } from './stock.policy.js';
import {
  countSchema,
  createVanSchema,
  createWarehouseSchema,
  levelsQuerySchema,
  movementsQuerySchema,
  moveSchema,
  updateVanSchema,
  updateWarehouseSchema,
  type Count,
  type CreateVan,
  type CreateWarehouse,
  type LevelsQuery,
  type Move,
  type MovementsQuery,
  type UpdateVan,
  type UpdateWarehouse,
} from './stock.schemas.js';
import { StockService } from './stock.service.js';

@Controller()
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly fleet: FleetService,
  ) {}

  @Get('warehouses')
  @Can(StockPolicy, 'read')
  warehouses() {
    return this.fleet.warehouses();
  }

  @Post('warehouses')
  @Can(StockPolicy, 'manageFleet')
  createWarehouse(@Body({ schema: createWarehouseSchema }) body: CreateWarehouse) {
    return this.fleet.createWarehouse(body);
  }

  @Patch('warehouses/:id')
  @Can(StockPolicy, 'manageFleet')
  updateWarehouse(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateWarehouseSchema }) body: UpdateWarehouse) {
    return this.fleet.updateWarehouse(id, body);
  }

  @Get('vans')
  @Can(StockPolicy, 'read')
  vans() {
    return this.fleet.vans();
  }

  @Post('vans')
  @Can(StockPolicy, 'manageFleet')
  createVan(@Body({ schema: createVanSchema }) body: CreateVan) {
    return this.fleet.createVan(body);
  }

  @Patch('vans/:id')
  @Can(StockPolicy, 'manageFleet')
  updateVan(@Param('id', { schema: uuidSchema }) id: string, @Body({ schema: updateVanSchema }) body: UpdateVan) {
    return this.fleet.updateVan(id, body);
  }

  @Get('stock/locations')
  @Can(StockPolicy, 'read')
  locations() {
    return this.stock.locations();
  }

  @Get('stock/levels')
  @Can(StockPolicy, 'read')
  levels(@Query({ schema: levelsQuerySchema }) query: LevelsQuery) {
    return this.stock.levels(query);
  }

  @Get('stock/movements')
  @Can(StockPolicy, 'read')
  movements(@Query({ schema: movementsQuerySchema }) query: MovementsQuery) {
    return this.stock.movements(query);
  }

  @Post('stock/movements')
  @Can(StockPolicy, 'move')
  move(@CurrentUser() actor: Actor, @Body({ schema: moveSchema }) body: Move) {
    return this.stock.move(actor, body);
  }

  /** An inventory count; answers the correcting movement, or null when nothing differed. */
  @Post('stock/counts')
  @Can(StockPolicy, 'count')
  count(@CurrentUser() actor: Actor, @Body({ schema: countSchema }) body: Count) {
    return this.stock.count(actor, body);
  }
}
