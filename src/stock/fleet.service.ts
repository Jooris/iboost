import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { toPoint, withLatLng } from '../common/geo.js';
import type { Database, Tx } from '../db/database.js';
import { stockLocations, users, vans, warehouses } from '../db/schema.js';
import type { CreateVan, CreateWarehouse, UpdateVan, UpdateWarehouse } from './stock.schemas.js';
import { StockService } from './stock.service.js';

/** Warehouses and vans, each with its stock location. */
@Injectable()
export class FleetService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly stock: StockService,
  ) {}

  async warehouses() {
    const rows = await this.db
      .select({ ...getTableColumns(warehouses), stockLocationId: stockLocations.id })
      .from(warehouses)
      .leftJoin(stockLocations, eq(stockLocations.warehouseId, warehouses.id))
      .orderBy(asc(warehouses.name));
    return rows.map(withLatLng);
  }

  async createWarehouse(input: CreateWarehouse) {
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx.insert(warehouses).values({ ...input, location: toPoint(input.location) }).returning({ id: warehouses.id });
      await this.stock.locationOf(tx, { warehouseId: row.id });
      return row.id;
    });
    return (await this.warehouses()).find((w) => w.id === id);
  }

  async updateWarehouse(id: string, input: UpdateWarehouse) {
    const { location, ...rest } = input;
    const [row] = await this.db
      .update(warehouses)
      .set({ ...rest, ...(location !== undefined && { location: toPoint(location) }) })
      .where(eq(warehouses.id, id))
      .returning({ id: warehouses.id });
    if (!row) throw new NotFoundException('Warehouse not found');
    return (await this.warehouses()).find((w) => w.id === id);
  }

  async vans() {
    const rows = await this.db
      .select({ ...getTableColumns(vans), stockLocationId: stockLocations.id })
      .from(vans)
      .leftJoin(stockLocations, eq(stockLocations.vanId, vans.id))
      .orderBy(asc(vans.licensePlate));
    return rows.map(withLatLng);
  }

  async createVan(input: CreateVan) {
    const id = await this.db.transaction(async (tx) => {
      if (input.installerId) await this.assertInstaller(tx, input.installerId);
      const [row] = await tx.insert(vans).values({ ...input, location: toPoint(input.location) }).returning({ id: vans.id });
      await this.stock.locationOf(tx, { vanId: row.id });
      return row.id;
    });
    return (await this.vans()).find((v) => v.id === id);
  }

  async updateVan(id: string, input: UpdateVan) {
    const { location, ...rest } = input;
    await this.db.transaction(async (tx) => {
      if (input.installerId) await this.assertInstaller(tx, input.installerId);
      const [row] = await tx
        .update(vans)
        .set({ ...rest, ...(location !== undefined && { location: toPoint(location) }) })
        .where(eq(vans.id, id))
        .returning({ id: vans.id });
      if (!row) throw new NotFoundException('Van not found');
    });
    return (await this.vans()).find((v) => v.id === id);
  }

  private async assertInstaller(tx: Tx, userId: string): Promise<void> {
    const [row] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.role, 'INSTALLER'), eq(users.active, true)));
    if (!row) throw new BadRequestException('A van is driven by an active installer');
  }
}
