import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import { items } from '../db/schema.js';

/** Active billboards of the company that suit the advertisement: same value or generic (null) for each criterion. */
export function matchCondition(c: { immoCompanyId: string; advertisementTypeId: string; purposeId: string; realEstateTypeId: string }): SQL {
  return and(
    eq(items.isBillboard, true),
    eq(items.active, true),
    eq(items.immoCompanyId, c.immoCompanyId),
    or(isNull(items.advertisementTypeId), eq(items.advertisementTypeId, c.advertisementTypeId)),
    or(isNull(items.purposeId), eq(items.purposeId, c.purposeId)),
    or(isNull(items.realEstateTypeId), eq(items.realEstateTypeId, c.realEstateTypeId)),
  )!;
}
