import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { priceListEntries } from '../db/schema.js';
import type { CreatePrice, UpdatePrice } from './price-list.schemas.js';

/** The price list: what a kind of work costs per advertisement type, by default or per company. */
@Injectable()
export class PriceListService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  list() {
    return this.db.select().from(priceListEntries).orderBy(asc(priceListEntries.jobTypeId), asc(priceListEntries.advertisementTypeId), asc(priceListEntries.validFrom));
  }

  async create(input: CreatePrice) {
    const [row] = await this.db.insert(priceListEntries).values(input).returning().catch(foreignKey);
    return row;
  }

  async update(id: string, input: UpdatePrice) {
    const [current] = await this.db.select().from(priceListEntries).where(eq(priceListEntries.id, id));
    if (!current) throw new NotFoundException('Price not found');
    const validFrom = input.validFrom ?? current.validFrom;
    const validTo = input.validTo === undefined ? current.validTo : input.validTo;
    if (validTo !== null && validTo < validFrom) throw new BadRequestException('validTo must not be before validFrom');
    const [row] = await this.db.update(priceListEntries).set(input).where(eq(priceListEntries.id, id)).returning().catch(foreignKey);
    if (!row) throw new NotFoundException('Price not found');
    return row;
  }

  async remove(id: string): Promise<void> {
    const [row] = await this.db.delete(priceListEntries).where(eq(priceListEntries.id, id)).returning({ id: priceListEntries.id });
    if (!row) throw new NotFoundException('Price not found');
  }
}

/** An unknown company, job type or advertisement type is the caller's mistake, not a 500. */
function foreignKey(error: unknown): never {
  for (let e: unknown = error; e; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: string }).code === '23503') throw new BadRequestException('Unknown company, job type or advertisement type');
  }
  throw error;
}
