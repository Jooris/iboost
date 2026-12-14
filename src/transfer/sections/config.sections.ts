import { and, asc, eq } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { CONFIG_LISTS, CONFIG_LIST_NAMES, createSchema, type ConfigListName } from '../../config/config-lists.js';
import { holidaySchema } from '../../config/config.schemas.js';
import { jobStatusTransitions, publicHolidays, settings, userRole } from '../../db/schema.js';
import { SETTING_DEFINITIONS, type SettingKey } from '../../settings/setting-definitions.js';
import { defineSection, ImportProblem } from '../transfer.types.js';

const ADMIN = ['ADMIN'] as const;
const column = (list: ConfigListName, key: string) => (CONFIG_LISTS[list].table as unknown as Record<string, AnyPgColumn>)[key];

// ---------------------------------------------------------------- lists

type ListRow = { list: ConfigListName; code: string } & Record<string, unknown>;

const listRow = z.discriminatedUnion(
  'list',
  CONFIG_LIST_NAMES.map((name) => createSchema(name).extend({ list: z.literal(name) })) as unknown as [z.ZodObject, ...z.ZodObject[]],
) as unknown as z.ZodType<ListRow>;

/** Every configurable list in one file, one row per value. */
export const listsSection = defineSection<ListRow>({
  roles: ADMIN,
  row: listRow,
  key: (r) => `${r.list}:${r.code}`,
  async export(db) {
    const rows: ListRow[] = [];
    for (const list of CONFIG_LIST_NAMES) {
      const { table, fields } = CONFIG_LISTS[list];
      for (const r of (await db.select().from(table).orderBy(asc(table.sortOrder), asc(table.code))) as Record<string, unknown>[]) {
        const extra = Object.fromEntries(Object.keys(fields).map((f) => [f, r[f]]));
        rows.push({ list, code: r.code as string, label: r.label, sortOrder: r.sortOrder, active: r.active, ...extra });
      }
    }
    return rows;
  },
  async apply({ tx }, { list, ...values }, existing) {
    const { table, default: rule } = CONFIG_LISTS[list];
    if (rule) {
      const groupFilter = (group: unknown) => (rule.group ? eq(column(list, rule.group), group) : undefined);
      const group = rule.group ? (values[rule.group] ?? existing?.[rule.group]) : undefined;
      if (values[rule.flag] === true && existing?.[rule.flag] !== true) {
        await tx.update(table).set({ [rule.flag]: false } as never).where(and(eq(column(list, rule.flag), true), groupFilter(group)));
      } else if (!existing && values[rule.flag] === undefined) {
        // As in the screen: the first value of its group becomes the default.
        const [other] = await tx.select({ id: table.id }).from(table).where(and(eq(column(list, rule.flag), true), groupFilter(group)));
        values[rule.flag] = !other;
      }
    }
    if (existing) await tx.update(table).set(values as never).where(eq(table.code, values.code as string));
    else await tx.insert(table).values(values as never);
  },
  /** Each list (or each phase, effect…) that has values keeps exactly one active default. */
  async finish({ tx }) {
    for (const list of CONFIG_LIST_NAMES) {
      const { table, default: rule } = CONFIG_LISTS[list];
      if (!rule) continue;
      const rows = (await tx.select().from(table)) as Record<string, unknown>[];
      const groups = new Set(rows.map((r) => (rule.group ? r[rule.group] : '')));
      for (const group of groups) {
        const of = rows.filter((r) => (rule.group ? r[rule.group] : '') === group);
        const defaults = of.filter((r) => r[rule.flag] === true);
        const where = rule.group ? ` for ${rule.group} ${String(group)}` : '';
        if (defaults.length !== 1) throw new ImportProblem(`${list}: exactly one value must be the default${where} (${rule.flag})`);
        if (defaults[0].active !== true) throw new ImportProblem(`${list}: the default${where} (${String(defaults[0].code)}) must be active`);
      }
    }
  },
});

// ---------------------------------------------------------------- status transitions

const ROLE_ORDER = userRole.enumValues;
const sortRoles = (roles: readonly (typeof ROLE_ORDER)[number][]) => [...new Set(roles)].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b));

const transitionRow = z
  .strictObject({
    from: z.string().trim().min(1),
    to: z.string().trim().min(1),
    allowedRoles: z.array(z.enum(ROLE_ORDER)).max(5).transform(sortRoles).optional(),
    requiresPhoto: z.boolean().optional(),
    requiresComment: z.boolean().optional(),
    autoAfterWorkingDays: z.int().min(0).max(250).nullable().optional(),
  })
  .refine((t) => t.from !== t.to, { path: ['to'], message: 'Must differ from "from"' });
type TransitionRow = z.infer<typeof transitionRow>;

/** Job status transitions, by the codes of their statuses. */
export const transitionsSection = defineSection<TransitionRow>({
  roles: ADMIN,
  row: transitionRow,
  key: (r) => `${r.from} > ${r.to}`,
  async export(db, refs) {
    const rows = await db.select().from(jobStatusTransitions);
    const out = await Promise.all(
      rows.map(async (t) => ({
        from: await refs.key('job-statuses', t.fromStatusId),
        to: await refs.key('job-statuses', t.toStatusId),
        allowedRoles: sortRoles(t.allowedRoles),
        requiresPhoto: t.requiresPhoto,
        requiresComment: t.requiresComment,
        autoAfterWorkingDays: t.autoAfterWorkingDays,
      })),
    );
    return out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  },
  async apply({ tx, refs }, { from, to, ...rules }, existing) {
    const fromStatusId = await refs.id('job-statuses', from);
    const toStatusId = await refs.id('job-statuses', to);
    if (existing) {
      await tx
        .update(jobStatusTransitions)
        .set(rules)
        .where(and(eq(jobStatusTransitions.fromStatusId, fromStatusId), eq(jobStatusTransitions.toStatusId, toStatusId)));
    } else {
      if (!rules.allowedRoles) throw new ImportProblem('allowedRoles: required for a new transition');
      await tx.insert(jobStatusTransitions).values({ fromStatusId, toStatusId, ...rules, allowedRoles: rules.allowedRoles });
    }
  },
});

// ---------------------------------------------------------------- public holidays

const holidayRow = z.strictObject({ date: z.iso.date(), ...holidaySchema.shape });
type HolidayRow = z.infer<typeof holidayRow>;

export const holidaysSection = defineSection<HolidayRow>({
  roles: ADMIN,
  row: holidayRow,
  key: (r) => r.date,
  export: (db) => db.select({ date: publicHolidays.date, label: publicHolidays.label }).from(publicHolidays).orderBy(asc(publicHolidays.date)),
  async apply({ tx }, row) {
    await tx.insert(publicHolidays).values(row).onConflictDoUpdate({ target: publicHolidays.date, set: { label: row.label } });
  },
});

// ---------------------------------------------------------------- settings

const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[];
const settingRow = z
  .strictObject({ key: z.enum(SETTING_KEYS as [SettingKey, ...SettingKey[]]), value: z.unknown() })
  .transform((row, ctx) => {
    const parsed = SETTING_DEFINITIONS[row.key].schema.safeParse(row.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue({ code: 'custom', path: ['value', ...issue.path], message: issue.message });
      return z.NEVER;
    }
    return { key: row.key, value: parsed.data as unknown };
  });
type SettingRow = z.infer<typeof settingRow>;

export const settingsSection = defineSection<SettingRow>({
  roles: ADMIN,
  row: settingRow,
  key: (r) => r.key,
  async export(db) {
    const rows = await db.select({ key: settings.key, value: settings.value }).from(settings);
    const order = (k: string) => (SETTING_KEYS.includes(k as SettingKey) ? SETTING_KEYS.indexOf(k as SettingKey) : SETTING_KEYS.length);
    return rows.filter((r) => SETTING_KEYS.includes(r.key as SettingKey)).sort((a, b) => order(a.key) - order(b.key)) as SettingRow[];
  },
  async apply({ tx }, row) {
    await tx.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: { value: row.value } });
  },
});
