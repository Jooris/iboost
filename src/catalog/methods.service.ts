import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, exists, gte, inArray, isNull, not, or, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../db/database.js';
import { installationMethods, items, methodGroundTypes, methodItems, methodRealEstateTypes } from '../db/schema.js';
import type { CreateMethod, SuggestMethods, UpdateMethod } from './catalog.schemas.js';

/** Installation methods with their grounds, real-estate types and bill of materials. */
@Injectable()
export class MethodsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(onlyActive: boolean) {
    const methods = await this.db
      .select()
      .from(installationMethods)
      .where(onlyActive ? eq(installationMethods.active, true) : undefined)
      .orderBy(asc(installationMethods.code));
    return this.withDetails(methods);
  }

  async get(id: string, onlyActive: boolean) {
    const [method] = await this.withDetails(
      await this.db
        .select()
        .from(installationMethods)
        .where(and(eq(installationMethods.id, id), onlyActive ? eq(installationMethods.active, true) : undefined)),
    );
    if (!method) throw new NotFoundException('Installation method not found');
    return method;
  }

  /** Active methods that fit the advertisement, quickest to install first. */
  async suggest(q: SuggestMethods) {
    const conditions: (SQL | undefined)[] = [
      eq(installationMethods.active, true),
      eq(installationMethods.advertisementTypeId, q.advertisementTypeId),
      q.groundTypeId
        ? exists(
            this.db
              .select({ one: methodGroundTypes.methodId })
              .from(methodGroundTypes)
              .where(and(eq(methodGroundTypes.methodId, installationMethods.id), eq(methodGroundTypes.groundTypeId, q.groundTypeId))),
          )
        : undefined,
      // No real-estate types listed = suits all.
      q.realEstateTypeId
        ? or(
            not(exists(this.db.select({ one: methodRealEstateTypes.methodId }).from(methodRealEstateTypes).where(eq(methodRealEstateTypes.methodId, installationMethods.id)))),
            exists(
              this.db
                .select({ one: methodRealEstateTypes.methodId })
                .from(methodRealEstateTypes)
                .where(and(eq(methodRealEstateTypes.methodId, installationMethods.id), eq(methodRealEstateTypes.realEstateTypeId, q.realEstateTypeId))),
            ),
          )
        : undefined,
      q.widthCm ? or(isNull(installationMethods.maxWidthCm), gte(installationMethods.maxWidthCm, q.widthCm)) : undefined,
      q.heightCm ? or(isNull(installationMethods.maxHeightCm), gte(installationMethods.maxHeightCm, q.heightCm)) : undefined,
    ];
    const methods = await this.db
      .select()
      .from(installationMethods)
      .where(and(...conditions))
      .orderBy(asc(installationMethods.installMinutes), asc(installationMethods.code));
    return this.withDetails(methods);
  }

  async create(input: CreateMethod) {
    const { groundTypeIds, realEstateTypeIds, items: bom, ...fields } = input;
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx.insert(installationMethods).values(fields).returning({ id: installationMethods.id });
      await this.replaceRelations(tx, row.id, { groundTypeIds, realEstateTypeIds, items: bom });
      return row.id;
    });
    return this.get(id, false);
  }

  async update(id: string, input: UpdateMethod) {
    const { groundTypeIds, realEstateTypeIds, items: bom, ...fields } = input;
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(installationMethods)
        .set(fields)
        .where(eq(installationMethods.id, id))
        .returning({ id: installationMethods.id });
      if (!row) throw new NotFoundException('Installation method not found');
      await this.replaceRelations(tx, id, { groundTypeIds, realEstateTypeIds, items: bom });
    });
    return this.get(id, false);
  }

  /** Replaces each relation that is given; leaves the others as they are. */
  private async replaceRelations(tx: Tx, methodId: string, r: Pick<UpdateMethod, 'groundTypeIds' | 'realEstateTypeIds' | 'items'>) {
    if (r.groundTypeIds) {
      await tx.delete(methodGroundTypes).where(eq(methodGroundTypes.methodId, methodId));
      await tx.insert(methodGroundTypes).values([...new Set(r.groundTypeIds)].map((groundTypeId) => ({ methodId, groundTypeId })));
    }
    if (r.realEstateTypeIds) {
      await tx.delete(methodRealEstateTypes).where(eq(methodRealEstateTypes.methodId, methodId));
      const ids = [...new Set(r.realEstateTypeIds)];
      if (ids.length) await tx.insert(methodRealEstateTypes).values(ids.map((realEstateTypeId) => ({ methodId, realEstateTypeId })));
    }
    if (r.items) {
      await tx.delete(methodItems).where(eq(methodItems.methodId, methodId));
      if (r.items.length) await tx.insert(methodItems).values(r.items.map((i) => ({ ...i, methodId })));
    }
  }

  private async withDetails<T extends { id: string }>(methods: T[]) {
    if (methods.length === 0) return [];
    const ids = methods.map((m) => m.id);
    const [grounds, estates, bom] = await Promise.all([
      this.db.select().from(methodGroundTypes).where(inArray(methodGroundTypes.methodId, ids)),
      this.db.select().from(methodRealEstateTypes).where(inArray(methodRealEstateTypes.methodId, ids)),
      this.db
        .select({
          methodId: methodItems.methodId,
          itemId: methodItems.itemId,
          sku: items.sku,
          name: items.name,
          kind: items.kind,
          quantity: methodItems.quantity,
          returnedOnRemoval: methodItems.returnedOnRemoval,
        })
        .from(methodItems)
        .innerJoin(items, eq(items.id, methodItems.itemId))
        .where(inArray(methodItems.methodId, ids))
        .orderBy(asc(items.sku)),
    ]);
    return methods.map((m) => ({
      ...m,
      groundTypeIds: grounds.filter((g) => g.methodId === m.id).map((g) => g.groundTypeId),
      realEstateTypeIds: estates.filter((e) => e.methodId === m.id).map((e) => e.realEstateTypeId),
      items: bom.filter((b) => b.methodId === m.id).map((b) => ({ ...b, methodId: undefined })),
    }));
  }
}
