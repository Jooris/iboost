import { z } from 'zod';
import * as s from '../db/schema.js';

// Every configurable list, managed by ADMIN users through /api/config/lists/:list.
// Each has code, label (nl/fr/en), sort order and active; some add fields and a "default" rule.

const labels = z.strictObject({
  nl: z.string().trim().min(1).max(200),
  fr: z.string().trim().min(1).max(200),
  en: z.string().trim().min(1).max(200),
});

const base = {
  code: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9_]*$/, 'Upper case letters, digits and _')
    .max(50),
  label: labels,
  sortOrder: z.int().min(0).max(100_000).optional(),
  active: z.boolean().optional(),
};

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A colour like #2563eb').nullable().optional();

/**
 * How a list's "default" works: at most one row is the default, per group when `group` is set
 * (one default status per phase). The engine needs it, so it can only be moved, not removed.
 */
interface DefaultRule {
  flag: string;
  group?: string;
}

interface ListDefinition {
  table: typeof s.purposes; // every list has the reference columns; extra columns are typed by `fields`
  fields: z.ZodRawShape;
  default?: DefaultRule;
}

const def = (table: unknown, fields: z.ZodRawShape = {}, d?: DefaultRule): ListDefinition => ({
  table: table as typeof s.purposes,
  fields,
  default: d,
});

export const CONFIG_LISTS = {
  purposes: def(s.purposes),
  'real-estate-types': def(s.realEstateTypes),
  'ground-types': def(s.groundTypes),
  'item-categories': def(s.itemCategories),
  'advertisement-types': def(s.advertisementTypes, { stickerApplicable: z.boolean().optional() }),
  urgencies: def(
    s.urgencies,
    {
      rank: z.int().min(0).max(100),
      deadlineWorkingDays: z.int().min(0).max(250),
      surchargePercent: z.int().min(-100).max(1000).optional(),
      isDefault: z.boolean().optional(),
    },
    { flag: 'isDefault' },
  ),
  'job-types': def(
    s.jobTypes,
    {
      effect: z.enum(s.jobEffect.enumValues),
      isDefaultForEffect: z.boolean().optional(),
      customerRequestable: z.boolean().optional(),
      defaultMinutes: z.int().min(1).max(24 * 60).nullable().optional(),
    },
    { flag: 'isDefaultForEffect', group: 'effect' },
  ),
  'job-statuses': def(
    s.jobStatuses,
    { phase: z.enum(s.jobPhase.enumValues), isDefaultForPhase: z.boolean().optional(), color },
    { flag: 'isDefaultForPhase', group: 'phase' },
  ),
  'project-statuses': def(
    s.projectStatuses,
    { phase: z.enum(s.projectPhase.enumValues), isDefaultForPhase: z.boolean().optional(), color },
    { flag: 'isDefaultForPhase', group: 'phase' },
  ),
  'advertisement-states': def(
    s.advertisementStates,
    { phase: z.enum(s.advertisementPhase.enumValues), isDefaultForPhase: z.boolean().optional(), color },
    { flag: 'isDefaultForPhase', group: 'phase' },
  ),
} satisfies Record<string, ListDefinition>;

export type ConfigListName = keyof typeof CONFIG_LISTS;
export const CONFIG_LIST_NAMES = Object.keys(CONFIG_LISTS) as ConfigListName[];
export const configListNameSchema = z.enum(CONFIG_LIST_NAMES as [ConfigListName, ...ConfigListName[]]);

export function createSchema(name: ConfigListName) {
  return z.strictObject({ ...base, ...CONFIG_LISTS[name].fields });
}

export function updateSchema(name: ConfigListName) {
  return createSchema(name).partial();
}
