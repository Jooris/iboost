import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { IMMO_ROLES } from '../../auth/actor.js';
import { normalizeEmail } from '../../auth/users.repository.js';
import { createCompanySchema } from '../../companies/companies.schemas.js';
import type { Tx } from '../../db/database.js';
import { absences, immoCompanies, users, workSchedules } from '../../db/schema.js';
import { absenceSchema, workScheduleSchema } from '../../planning/planning.schemas.js';
import { createUserSchema } from '../../users/users.schemas.js';
import { defineSection, ImportProblem } from '../transfer.types.js';

const email = z.email().max(320).transform(normalizeEmail);

// ---------------------------------------------------------------- immo companies

const companyRow = createCompanySchema.extend({ active: z.boolean().optional() });
type CompanyRow = z.infer<typeof companyRow>;

/** Immo companies, by name (other files refer to them by name). */
export const companiesSection = defineSection<CompanyRow>({
  roles: ['ADMIN'],
  row: companyRow,
  key: (r) => r.name,
  export: (db) =>
    db
      .select({
        name: immoCompanies.name,
        vatNumber: immoCompanies.vatNumber,
        billingEmail: immoCompanies.billingEmail,
        street: immoCompanies.street,
        houseNumber: immoCompanies.houseNumber,
        box: immoCompanies.box,
        postalCode: immoCompanies.postalCode,
        city: immoCompanies.city,
        country: immoCompanies.country,
        logoUrl: immoCompanies.logoUrl,
        brandColor: immoCompanies.brandColor,
        defaultLocale: immoCompanies.defaultLocale,
        active: immoCompanies.active,
      })
      .from(immoCompanies)
      .orderBy(asc(immoCompanies.name)),
  async apply({ tx, refs }, row, existing) {
    if (existing) await tx.update(immoCompanies).set(row).where(eq(immoCompanies.id, await refs.id('companies', row.name)));
    else await tx.insert(immoCompanies).values(row);
  },
});

// ---------------------------------------------------------------- users

const userRow = createUserSchema
  .omit({ immoCompanyId: true })
  .extend({
    email,
    /** The user's immo company, by name; null for ImmoBoost staff. */
    company: z.string().trim().min(1).max(200).nullable().optional(),
    active: z.boolean().optional(),
  });
type UserRow = z.infer<typeof userRow>;

/** Users, by e-mail address. New users get the same invitation e-mail as when added by hand. */
export const usersSection = defineSection<UserRow>({
  roles: ['ADMIN'],
  row: userRow,
  key: (r) => r.email,
  async export(db, refs) {
    const rows = await db.select().from(users).orderBy(asc(users.email));
    return Promise.all(
      rows.map(async (u) => ({
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        phone: u.phone,
        role: u.role,
        locale: u.locale,
        company: await refs.optionalKey('companies', u.immoCompanyId),
        active: u.active,
      })),
    );
  },
  async apply({ tx, refs, actor, services, afterCommit }, { company, ...fields }, existing) {
    if (!existing) {
      const immoRole = IMMO_ROLES.includes(fields.role);
      if (immoRole !== !!company) throw new ImportProblem(immoRole ? 'company: an immo company user needs an immo company' : 'company: ImmoBoost staff belong to no immo company');
      await tx.insert(users).values({ ...fields, immoCompanyId: company ? await refs.id('companies', company) : null });
      if (fields.active !== false) afterCommit(() => services.passwordReset.request(fields.email));
      return;
    }
    if (company !== undefined && company !== existing.company) throw new ImportProblem('company: a user cannot move to another immo company');
    if (fields.role && IMMO_ROLES.includes(fields.role) !== IMMO_ROLES.includes(existing.role)) {
      throw new ImportProblem('role: a user cannot move between ImmoBoost and an immo company');
    }
    const id = await refs.id('users', fields.email);
    if (id === actor.id && ((fields.role && fields.role !== actor.role) || fields.active === false)) {
      throw new ImportProblem('You cannot change your own role or deactivate yourself');
    }
    await tx.update(users).set(fields).where(eq(users.id, id));
    if (fields.active === false && existing.active !== false) afterCommit(() => services.signIn.signOutEverywhere(id));
  },
});

// ---------------------------------------------------------------- installers' hours and absences

const byStart = <T extends { startDate: string; endDate: string }>(rows: T[]) => [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
const byWeekday = <T extends { weekday: number; startTime: string }>(rows: T[]) => [...rows].sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));

const scheduleRow = z.strictObject({
  installer: email,
  /** Weekly working hours; empty = the default hours on working weekdays. */
  week: workScheduleSchema.transform(byWeekday).optional(),
  absences: z
    .array(absenceSchema.transform((a) => ({ startDate: a.startDate, endDate: a.endDate, reason: a.reason ?? null })))
    .max(1000)
    .transform(byStart)
    .optional(),
});
type ScheduleRow = z.infer<typeof scheduleRow>;

async function installerId(tx: Tx, email: string): Promise<string> {
  const [row] = await tx.select({ id: users.id }).from(users).where(and(eq(users.email, email), eq(users.role, 'INSTALLER')));
  if (!row) throw new ImportProblem(`installer: no installer with e-mail "${email}"`);
  return row.id;
}

/** Each installer's weekly hours and absences, by e-mail address. */
export const schedulesSection = defineSection<ScheduleRow>({
  roles: ['ADMIN', 'PLANNER'],
  row: scheduleRow,
  key: (r) => r.installer,
  async export(db) {
    const installers = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.role, 'INSTALLER')).orderBy(asc(users.email));
    const ids = installers.map((i) => i.id);
    if (ids.length === 0) return [];
    const [week, away] = await Promise.all([
      db.select().from(workSchedules).where(inArray(workSchedules.installerId, ids)),
      db.select().from(absences).where(inArray(absences.installerId, ids)),
    ]);
    return installers.map((i) => ({
      installer: i.email,
      week: byWeekday(week.filter((w) => w.installerId === i.id).map((w) => ({ weekday: w.weekday, startTime: w.startTime.slice(0, 5), endTime: w.endTime.slice(0, 5) }))),
      absences: byStart(away.filter((a) => a.installerId === i.id).map((a) => ({ startDate: a.startDate, endDate: a.endDate, reason: a.reason }))),
    }));
  },
  async apply({ tx }, row) {
    const id = await installerId(tx, row.installer);
    if (row.week) {
      await tx.delete(workSchedules).where(eq(workSchedules.installerId, id));
      if (row.week.length) await tx.insert(workSchedules).values(row.week.map((w) => ({ ...w, installerId: id })));
    }
    if (row.absences) {
      await tx.delete(absences).where(eq(absences.installerId, id));
      if (row.absences.length) await tx.insert(absences).values(row.absences.map((a) => ({ ...a, installerId: id })));
    }
  },
});
