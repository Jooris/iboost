import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, ilike, isNull, or, type SQL } from 'drizzle-orm';
import { isImmoUser, type Actor } from '../auth/actor.js';
import type { Database } from '../db/database.js';
import { items } from '../db/schema.js';
import type { CreateItem, ListItems, UpdateItem } from './catalog.schemas.js';

@Injectable()
export class ItemsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  list(actor: Actor, f: ListItems) {
    const like = f.q && `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const conditions: (SQL | undefined)[] = [
      this.scope(actor),
      f.kind ? eq(items.kind, f.kind) : undefined,
      f.immoCompanyId === 'generic' ? isNull(items.immoCompanyId) : f.immoCompanyId ? eq(items.immoCompanyId, f.immoCompanyId) : undefined,
      f.advertisementTypeId ? eq(items.advertisementTypeId, f.advertisementTypeId) : undefined,
      f.categoryId ? eq(items.categoryId, f.categoryId) : undefined,
      f.active !== undefined ? eq(items.active, f.active) : undefined,
      f.billboard !== undefined ? eq(items.isBillboard, f.billboard) : undefined,
      like ? or(ilike(items.sku, like), ilike(items.name, like)) : undefined,
    ];
    return this.db.select().from(items).where(and(...conditions)).orderBy(asc(items.sku));
  }

  async get(actor: Actor, id: string) {
    const [row] = await this.db.select().from(items).where(and(eq(items.id, id), this.scope(actor)));
    if (!row) throw new NotFoundException('Item not found');
    return row;
  }

  async create(input: CreateItem) {
    const [row] = await this.db.insert(items).values(input).returning();
    return row;
  }

  async update(id: string, input: UpdateItem) {
    const [row] = await this.db.update(items).set(input).where(eq(items.id, id)).returning();
    if (!row) throw new NotFoundException('Item not found');
    return row;
  }

  /** Immo users see active materials: generic ones and their own company's. */
  private scope(actor: Actor): SQL | undefined {
    if (!isImmoUser(actor)) return undefined;
    return and(
      eq(items.active, true),
      eq(items.kind, 'MATERIAL'),
      or(isNull(items.immoCompanyId), eq(items.immoCompanyId, actor.immoCompanyId)),
    );
  }
}
