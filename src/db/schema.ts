import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  geometry,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// See docs/domain.md for the meaning of every entity.
//
// Types, statuses, urgencies, labels and settings are rows in reference tables, managed in the app.
// The only fixed values in code are the *behaviours* the workflow engine implements: phases
// (what a status means to the engine) and effects (what a job type does to an advertisement).
// Statuses and types point to one of those; codes and labels are free.

// ---------------------------------------------------------------- engine behaviours (fixed)

/** What a job status means to the engine. Several statuses may share a phase. */
export const jobPhase = pgEnum('job_phase', [
  'REQUESTED', // waiting to be planned (also: rejected, to be redone)
  'PLANNED', // in a day plan
  'IN_PROGRESS', // installer on site
  'WORK_DONE', // executed; under review by ImmoBoost or the customer
  'ACCEPTED', // accepted by the customer: ready to invoice
  'INVOICED', // on an issued invoice
  'CANCELLED',
]);
/** What a job type does to its advertisement once the work is done. */
export const jobEffect = pgEnum('job_effect', [
  'INSTALL', // advertisement goes on site
  'SERVICE', // repair, change…: no state change
  'STICKER', // "sold/rented" sticker added
  'REMOVE', // advertisement taken away
]);
export const projectPhase = pgEnum('project_phase', ['OPEN', 'SIGNED', 'CLOSING', 'CLOSED']);
export const advertisementPhase = pgEnum('advertisement_phase', ['REQUESTED', 'ACTIVE', 'REMOVED', 'CANCELLED']);

// ---------------------------------------------------------------- technical enums (fixed)

/** Roles are tied to permissions in code; which role may do which status change is data. */
export const userRole = pgEnum('user_role', ['IMMO_AGENT', 'IMMO_ADMIN', 'PLANNER', 'INSTALLER', 'ADMIN']);
/** The languages the user interface is translated into. */
export const locale = pgEnum('locale', ['nl', 'fr', 'en']);
export const itemKind = pgEnum('item_kind', ['MATERIAL', 'TOOL']);
export const materialDirection = pgEnum('material_direction', ['OUT', 'IN']);
export const stockLocationType = pgEnum('stock_location_type', ['WAREHOUSE', 'VAN', 'SITE']);
export const dayPlanStatus = pgEnum('day_plan_status', ['DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'DONE']);
export const routeStopType = pgEnum('route_stop_type', ['START', 'JOB', 'WAREHOUSE', 'END', 'BREAK']);
/** What a change by hand did to a published day plan, for the installer's notification. */
export const dayPlanChangeKind = pgEnum('day_plan_change_kind', ['STOP_ADDED', 'STOP_REMOVED', 'STOP_RESCHEDULED']);
/** What an installer's own change did to their day, for the planner's "planning changes" list. */
export const planningChangeKind = pgEnum('planning_change_kind', ['NOT_COMPLETED', 'TAKEN_FROM_BACKLOG', 'REMOVED_BY_INSTALLER']);
export const invoiceStatus = pgEnum('invoice_status', ['DRAFT', 'ISSUED', 'PAID', 'CANCELLED']);
/** Where a payment was learnt from: typed by an admin, a CODA bank statement, or (later) a bank API. */
export const paymentSource = pgEnum('payment_source', ['MANUAL', 'CODA', 'BANK_API']);
/**
 * What the matcher made of a payment: on an invoice for its exact open amount, on an invoice for
 * another amount (too little or too much), on no invoice yet, or set aside by an admin.
 */
export const paymentMatch = pgEnum('payment_match', ['MATCHED', 'DEVIATING', 'UNMATCHED', 'IGNORED']);
/** How a device gets notifications: Web Push from the browser; native app tokens (FCM, APNs) later. */
export const pushSubscriptionKind = pgEnum('push_subscription_kind', ['webpush']);

/** A text in every UI language. */
export type Labels = { nl: string; fr: string; en: string };

/** A problem with a day plan the planner accepted when changing it by hand (see docs/domain.md). */
export type DayPlanWarning =
  | { code: 'DAY_TOO_LONG'; minutesLate: number }
  | { code: 'VAN_OVER_CAPACITY'; excessLiters: number; excessKg: number }
  | { code: 'NOT_WORKING' }
  | { code: 'ABSENT' }
  | { code: 'HOLIDAY' }
  | { code: 'DEADLINE'; jobId: string; deadline: string; daysLate: number }
  /** The job's visit falls outside its project's planning restriction (day or hours). */
  | { code: 'RESTRICTION'; jobId: string };

/**
 * One rule of a project's planning restriction: work there may only be done when one of the
 * rules holds for the whole visit. `from` null = from the start of the day, `to` null = until
 * its end. No rules (null) = any working day, any time.
 */
export type PlanningRestrictionRule = {
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  weekdays: number[];
  /** HH:MM */
  from: string | null;
  /** HH:MM */
  to: string | null;
};

/** A break in a day plan, after a job stop (null = before the first one). */
export type DayPlanBreak = { id: string; afterStopId: string | null; minutes: number };

// ---------------------------------------------------------------- shared columns

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Columns every reference table has: a stable code for integrations, labels for people. */
const referenceColumns = () => ({
  id: id(),
  code: text().notNull().unique(),
  label: jsonb().$type<Labels>().notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Postal address + geocoded point (WGS84, x = longitude, y = latitude). */
const address = () => ({
  street: text().notNull(),
  houseNumber: text('house_number').notNull(),
  box: text(),
  postalCode: text('postal_code').notNull(),
  city: text().notNull(),
  country: text().notNull().default('BE'),
  location: geometry({ type: 'point', mode: 'xy', srid: 4326 }),
});

// ---------------------------------------------------------------- reference data

export const purposes = pgTable('purposes', referenceColumns());
export const realEstateTypes = pgTable('real_estate_types', referenceColumns());
export const groundTypes = pgTable('ground_types', referenceColumns());
export const itemCategories = pgTable('item_categories', referenceColumns());

export const advertisementTypes = pgTable('advertisement_types', {
  ...referenceColumns(),
  /** Gets a "sold/rented" sticker job when its project is signed. */
  stickerApplicable: boolean('sticker_applicable').notNull().default(false),
});

export const urgencies = pgTable(
  'urgencies',
  {
    ...referenceColumns(),
    /** Higher = more urgent: planning order and weight of a missed deadline. */
    rank: smallint().notNull(),
    deadlineWorkingDays: smallint('deadline_working_days').notNull(),
    surchargePercent: smallint('surcharge_percent').notNull().default(0),
    /** Used for new projects when none is chosen. */
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [
    uniqueIndex('urgencies_one_default').on(t.isDefault).where(sql`${t.isDefault}`),
    check('urgencies_deadline', sql`${t.deadlineWorkingDays} >= 0`),
  ],
);

export const jobTypes = pgTable(
  'job_types',
  {
    ...referenceColumns(),
    effect: jobEffect().notNull(),
    /** The type the engine creates for this effect (e.g. the sticker job when a project is signed). */
    isDefaultForEffect: boolean('is_default_for_effect').notNull().default(false),
    /** Immo agents may request it on an advertisement that is on site (repair, change…). */
    customerRequestable: boolean('customer_requestable').notNull().default(false),
    /** Fixed duration; null = from the installation method. */
    defaultMinutes: integer('default_minutes'),
  },
  (t) => [uniqueIndex('job_types_one_default_per_effect').on(t.effect).where(sql`${t.isDefaultForEffect}`)],
);

export const jobStatuses = pgTable(
  'job_statuses',
  {
    ...referenceColumns(),
    phase: jobPhase().notNull(),
    /** The status the engine sets when it moves a job into this phase. */
    isDefaultForPhase: boolean('is_default_for_phase').notNull().default(false),
    color: text(),
  },
  (t) => [uniqueIndex('job_statuses_one_default_per_phase').on(t.phase).where(sql`${t.isDefaultForPhase}`)],
);

/** Allowed manual status changes and who may make them. The engine's own moves don't need a row. */
export const jobStatusTransitions = pgTable(
  'job_status_transitions',
  {
    id: id(),
    // No cascade: a status that transitions use can't be deleted (remove the transitions first).
    fromStatusId: uuid('from_status_id')
      .notNull()
      .references(() => jobStatuses.id),
    toStatusId: uuid('to_status_id')
      .notNull()
      .references(() => jobStatuses.id),
    allowedRoles: userRole('allowed_roles').array().notNull(),
    requiresPhoto: boolean('requires_photo').notNull().default(false),
    requiresComment: boolean('requires_comment').notNull().default(false),
    /**
     * Set = the engine makes this change by itself once a job has been this many working days
     * in the from-status (e.g. approve validated work the customer didn't react to).
     */
    autoAfterWorkingDays: smallint('auto_after_working_days'),
  },
  (t) => [
    unique('job_status_transitions_uq').on(t.fromStatusId, t.toStatusId),
    check('job_status_transitions_differ', sql`${t.fromStatusId} <> ${t.toStatusId}`),
    check('job_status_transitions_auto', sql`${t.autoAfterWorkingDays} is null or ${t.autoAfterWorkingDays} >= 0`),
    index('job_status_transitions_auto_idx').on(t.fromStatusId).where(sql`${t.autoAfterWorkingDays} is not null`),
  ],
);

export const projectStatuses = pgTable(
  'project_statuses',
  {
    ...referenceColumns(),
    phase: projectPhase().notNull(),
    isDefaultForPhase: boolean('is_default_for_phase').notNull().default(false),
    color: text(),
  },
  (t) => [uniqueIndex('project_statuses_one_default_per_phase').on(t.phase).where(sql`${t.isDefaultForPhase}`)],
);

export const advertisementStates = pgTable(
  'advertisement_states',
  {
    ...referenceColumns(),
    phase: advertisementPhase().notNull(),
    isDefaultForPhase: boolean('is_default_for_phase').notNull().default(false),
    color: text(),
  },
  (t) => [
    uniqueIndex('advertisement_states_one_default_per_phase').on(t.phase).where(sql`${t.isDefaultForPhase}`),
  ],
);

/** Days that don't count as working days for deadlines and planning. */
export const publicHolidays = pgTable('public_holidays', {
  date: date({ mode: 'string' }).primaryKey(),
  label: jsonb().$type<Labels>().notNull(),
});

/** Application-wide settings (VAT, time zone, working weekdays…); see src/settings. */
export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- organisations & users

export const immoCompanies = pgTable('immo_companies', {
  id: id(),
  name: text().notNull(),
  vatNumber: text('vat_number').unique(),
  billingEmail: text('billing_email'),
  ...address(),
  logoUrl: text('logo_url'),
  brandColor: text('brand_color'),
  defaultLocale: locale('default_locale').notNull().default('nl'),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text().notNull().unique(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text(),
    role: userRole().notNull(),
    locale: locale().notNull().default('nl'),
    /** scrypt hash (PasswordHasher); null until the user sets a password from the invitation link. */
    passwordHash: text('password_hash'),
    /** Set for IMMO_AGENT / IMMO_ADMIN, null for ImmoBoost staff. */
    immoCompanyId: uuid('immo_company_id').references(() => immoCompanies.id),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('users_immo_company_idx').on(t.immoCompanyId),
    check(
      'users_company_matches_role',
      sql`(${t.role} in ('IMMO_AGENT', 'IMMO_ADMIN')) = (${t.immoCompanyId} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------- authentication state (@nestjs/authentication stores)

export const authSessions = pgTable(
  'auth_sessions',
  {
    /** SHA-256 of the cookie token; the token itself is never stored. */
    id: text().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull(),
    mfa: jsonb(),
    metadata: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId), index('auth_sessions_expires_idx').on(t.expiresAt)],
);

/** Password reset / invitation links, stored by the SHA-256 of the token. */
export const authEmailTokens = pgTable(
  'auth_email_tokens',
  {
    id: text().primaryKey(),
    purpose: text().notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    fingerprint: text(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('auth_email_tokens_user_idx').on(t.userId), index('auth_email_tokens_expires_idx').on(t.expiresAt)],
);

/** A company's own deadline and surcharge for an urgency, instead of the urgency's defaults. */
export const urgencyOverrides = pgTable(
  'urgency_overrides',
  {
    id: id(),
    immoCompanyId: uuid('immo_company_id')
      .notNull()
      .references(() => immoCompanies.id, { onDelete: 'cascade' }),
    urgencyId: uuid('urgency_id')
      .notNull()
      .references(() => urgencies.id),
    deadlineWorkingDays: smallint('deadline_working_days').notNull(),
    surchargePercent: smallint('surcharge_percent').notNull(),
  },
  (t) => [unique('urgency_overrides_uq').on(t.immoCompanyId, t.urgencyId)],
);

// ---------------------------------------------------------------- catalog

export const items = pgTable(
  'items',
  {
    id: id(),
    sku: text().notNull().unique(),
    name: text().notNull(),
    kind: itemKind().notNull(),
    categoryId: uuid('category_id').references(() => itemCategories.id),
    /** Null = generic (concrete block, wood); set = branded for that immo company. */
    immoCompanyId: uuid('immo_company_id').references(() => immoCompanies.id),
    /** For branded panels/stickers: what they show, and in which language. */
    purposeId: uuid('purpose_id').references(() => purposes.id),
    advertisementTypeId: uuid('advertisement_type_id').references(() => advertisementTypes.id),
    /** This item is the "sold/rented" sticker for its company + purpose + language. */
    isSignedSticker: boolean('is_signed_sticker').notNull().default(false),
    locale: locale(),
    widthCm: integer('width_cm'),
    heightCm: integer('height_cm'),
    unit: text().notNull().default('pcs'),
    volumeLiters: doublePrecision('volume_liters').notNull().default(0),
    weightKg: doublePrecision('weight_kg').notNull().default(0),
    /** Price billed to the immo company when this item is used, in euro cents. Null = not billed. */
    unitPriceCents: integer('unit_price_cents'),
    /**
     * A billboard: the board an advertisement puts on site, always one immo company's, managed on
     * its own admin screen. Its purpose, advertisement type and real-estate type say which
     * advertisements it suits (null = any). Every new advertisement needs one.
     */
    isBillboard: boolean('is_billboard').notNull().default(false),
    realEstateTypeId: uuid('real_estate_type_id').references(() => realEstateTypes.id),
    /** The billboard's picture in file storage (private, served through the API). */
    pictureKey: text('picture_key'),
    pictureContentType: text('picture_content_type'),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('items_immo_company_idx').on(t.immoCompanyId),
    check('items_billboard_company', sql`not ${t.isBillboard} or (${t.immoCompanyId} is not null and ${t.kind} = 'MATERIAL')`),
  ],
);

export const installationMethods = pgTable('installation_methods', {
  id: id(),
  code: text().notNull().unique(),
  label: jsonb().$type<Labels>().notNull(),
  description: text(),
  advertisementTypeId: uuid('advertisement_type_id')
    .notNull()
    .references(() => advertisementTypes.id),
  maxWidthCm: integer('max_width_cm'),
  maxHeightCm: integer('max_height_cm'),
  installMinutes: integer('install_minutes').notNull(),
  removeMinutes: integer('remove_minutes').notNull(),
  serviceMinutes: integer('service_minutes').notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Grounds a method can be used on. */
export const methodGroundTypes = pgTable(
  'method_ground_types',
  {
    methodId: uuid('method_id')
      .notNull()
      .references(() => installationMethods.id, { onDelete: 'cascade' }),
    groundTypeId: uuid('ground_type_id')
      .notNull()
      .references(() => groundTypes.id),
  },
  (t) => [uniqueIndex('method_ground_types_pk').on(t.methodId, t.groundTypeId)],
);

/** Real-estate types a method suits; none = all. */
export const methodRealEstateTypes = pgTable(
  'method_real_estate_types',
  {
    methodId: uuid('method_id')
      .notNull()
      .references(() => installationMethods.id, { onDelete: 'cascade' }),
    realEstateTypeId: uuid('real_estate_type_id')
      .notNull()
      .references(() => realEstateTypes.id),
  },
  (t) => [uniqueIndex('method_real_estate_types_pk').on(t.methodId, t.realEstateTypeId)],
);

/** Bill of materials and tools for an installation method. */
export const methodItems = pgTable(
  'method_items',
  {
    id: id(),
    methodId: uuid('method_id')
      .notNull()
      .references(() => installationMethods.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    quantity: doublePrecision().notNull(),
    /** Material brought back to the van when the advertisement is removed. */
    returnedOnRemoval: boolean('returned_on_removal').notNull().default(false),
  },
  (t) => [uniqueIndex('method_items_method_item_uq').on(t.methodId, t.itemId)],
);

// ---------------------------------------------------------------- projects & advertisements

export const projects = pgTable(
  'projects',
  {
    id: id(),
    immoCompanyId: uuid('immo_company_id')
      .notNull()
      .references(() => immoCompanies.id),
    responsibleAgentId: uuid('responsible_agent_id')
      .notNull()
      .references(() => users.id),
    /** The immo company's own reference for the property. */
    reference: text(),
    ...address(),
    purposeId: uuid('purpose_id')
      .notNull()
      .references(() => purposes.id),
    realEstateTypeId: uuid('real_estate_type_id')
      .notNull()
      .references(() => realEstateTypes.id),
    urgencyId: uuid('urgency_id')
      .notNull()
      .references(() => urgencies.id),
    statusId: uuid('status_id')
      .notNull()
      .references(() => projectStatuses.id),
    accessNotes: text('access_notes'),
    /** When work may be done there; set by the requester or the office, kept by every planning. */
    planningRestriction: jsonb('planning_restriction').$type<PlanningRestrictionRule[]>(),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    closeRequestedAt: timestamp('close_requested_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdById: uuid('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('projects_company_status_idx').on(t.immoCompanyId, t.statusId, t.createdAt),
    index('projects_location_idx').using('gist', t.location),
  ],
);

export const advertisements = pgTable(
  'advertisements',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    typeId: uuid('type_id')
      .notNull()
      .references(() => advertisementTypes.id),
    /** The branded product (panel, sticker…) placed on site. */
    productItemId: uuid('product_item_id').references(() => items.id),
    methodId: uuid('method_id').references(() => installationMethods.id),
    groundTypeId: uuid('ground_type_id').references(() => groundTypes.id),
    widthCm: integer('width_cm'),
    heightCm: integer('height_cm'),
    /** Height above ground of the bottom edge. */
    mountingHeightCm: integer('mounting_height_cm'),
    purposeId: uuid('purpose_id')
      .notNull()
      .references(() => purposes.id),
    urgencyId: uuid('urgency_id')
      .notNull()
      .references(() => urgencies.id),
    stateId: uuid('state_id')
      .notNull()
      .references(() => advertisementStates.id),
    hasSignedSticker: boolean('has_signed_sticker').notNull().default(false),
    placementNotes: text('placement_notes'),
    installedAt: timestamp('installed_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdById: uuid('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('advertisements_project_idx').on(t.projectId)],
);

// ---------------------------------------------------------------- jobs

export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    advertisementId: uuid('advertisement_id')
      .notNull()
      .references(() => advertisements.id),
    /** Denormalised from the advertisement for planning queries. */
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    typeId: uuid('type_id')
      .notNull()
      .references(() => jobTypes.id),
    statusId: uuid('status_id')
      .notNull()
      .references(() => jobStatuses.id),
    /** When the job entered its current status; drives automatic transitions. */
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
    urgencyId: uuid('urgency_id')
      .notNull()
      .references(() => urgencies.id),
    /** Last calendar day the job should be done (inclusive). */
    deadline: date({ mode: 'string' }).notNull(),
    dependsOnJobId: uuid('depends_on_job_id').references((): AnyPgColumn => jobs.id),
    estimatedMinutes: integer('estimated_minutes').notNull(),
    description: text(),
    requestedById: uuid('requested_by_id')
      .notNull()
      .references(() => users.id),
    assignedInstallerId: uuid('assigned_installer_id').references(() => users.id),
    plannedDate: date('planned_date', { mode: 'string' }),
    /**
     * Set when the job was still open as the installer closed their day (or they took it out of
     * their day): the planned date it came back from. Cleared when it is planned again.
     */
    returnedFromDate: date('returned_from_date', { mode: 'string' }),
    invoiceLineId: uuid('invoice_line_id').references((): AnyPgColumn => invoiceLines.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('jobs_status_deadline_idx').on(t.statusId, t.deadline),
    index('jobs_advertisement_idx').on(t.advertisementId),
    index('jobs_project_idx').on(t.projectId),
    index('jobs_installer_date_idx').on(t.assignedInstallerId, t.plannedDate),
  ],
);

/** Every status change of a job: who, when, why. The job's current status is jobs.status_id. */
export const jobStatusHistory = pgTable(
  'job_status_history',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fromStatusId: uuid('from_status_id').references(() => jobStatuses.id),
    toStatusId: uuid('to_status_id')
      .notNull()
      .references(() => jobStatuses.id),
    /** Null = changed by the engine (e.g. cancelled because the project closed). */
    changedById: uuid('changed_by_id').references(() => users.id),
    /** Made by an automatic transition (e.g. approved after the waiting period). */
    automatic: boolean().notNull().default(false),
    comment: text(),
    createdAt: createdAt(),
  },
  (t) => [index('job_status_history_job_idx').on(t.jobId, t.createdAt)],
);

/**
 * Materials (and tools) a job needs (OUT) or brings back from the site (IN): `quantity` is the
 * plan; `used_quantity` what the installer confirmed when finishing (null = not confirmed). A
 * material the installer used without it being planned is a line with quantity 0.
 */
export const jobItems = pgTable(
  'job_items',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    direction: materialDirection().notNull(),
    /** Planned; 0 for a line the installer added when finishing. */
    quantity: doublePrecision().notNull(),
    /** Confirmed by the installer when finishing (0 = not used); null = not confirmed, the plan counts. */
    usedQuantity: doublePrecision('used_quantity'),
  },
  (t) => [uniqueIndex('job_items_uq').on(t.jobId, t.itemId, t.direction)],
);

export const jobPhotos = pgTable(
  'job_photos',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    takenAt: timestamp('taken_at', { withTimezone: true }),
    location: geometry({ type: 'point', mode: 'xy', srid: 4326 }),
    uploadedById: uuid('uploaded_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('job_photos_job_idx').on(t.jobId)],
);

/**
 * ImmoBoost's internal comments on a project or one of its jobs (job_id set). Only ImmoBoost
 * staff read and write them; the immo company never sees them.
 */
export const comments = pgTable(
  'comments',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    /** Set: about this job of the project. */
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('comments_project_idx').on(t.projectId, t.createdAt), index('comments_job_idx').on(t.jobId, t.createdAt)],
);

// ---------------------------------------------------------------- vans, installers, schedules

export const warehouses = pgTable('warehouses', {
  id: id(),
  name: text().notNull(),
  ...address(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const vans = pgTable('vans', {
  id: id(),
  licensePlate: text('license_plate').notNull().unique(),
  name: text(),
  /** Installer who drives it; one van per installer. */
  installerId: uuid('installer_id')
    .unique()
    .references(() => users.id),
  /** Home base: where the van starts and ends the day. */
  ...address(),
  capacityLiters: doublePrecision('capacity_liters').notNull(),
  maxPayloadKg: doublePrecision('max_payload_kg').notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Weekly working schedule of an installer; several rows per weekday allow split shifts. */
export const workSchedules = pgTable(
  'work_schedules',
  {
    id: id(),
    installerId: uuid('installer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** ISO weekday: 1 = Monday … 7 = Sunday. */
    weekday: smallint().notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (t) => [
    index('work_schedules_installer_idx').on(t.installerId),
    check('work_schedules_weekday', sql`${t.weekday} between 1 and 7`),
    check('work_schedules_times', sql`${t.startTime} < ${t.endTime}`),
  ],
);

export const absences = pgTable(
  'absences',
  {
    id: id(),
    installerId: uuid('installer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    reason: text(),
  },
  (t) => [index('absences_installer_idx').on(t.installerId, t.startDate)],
);

// ---------------------------------------------------------------- stock

export const stockLocations = pgTable(
  'stock_locations',
  {
    id: id(),
    type: stockLocationType().notNull(),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    vanId: uuid('van_id').references(() => vans.id),
    projectId: uuid('project_id').references(() => projects.id),
  },
  (t) => [
    uniqueIndex('stock_locations_warehouse_uq').on(t.warehouseId),
    uniqueIndex('stock_locations_van_uq').on(t.vanId),
    uniqueIndex('stock_locations_project_uq').on(t.projectId),
    check(
      'stock_locations_one_owner',
      sql`(${t.type} = 'WAREHOUSE' and ${t.warehouseId} is not null and ${t.vanId} is null and ${t.projectId} is null)
       or (${t.type} = 'VAN' and ${t.vanId} is not null and ${t.warehouseId} is null and ${t.projectId} is null)
       or (${t.type} = 'SITE' and ${t.projectId} is not null and ${t.warehouseId} is null and ${t.vanId} is null)`,
    ),
  ],
);

/** Current quantity per location; kept in step with stock_movements in the same transaction. */
export const stockLevels = pgTable(
  'stock_levels',
  {
    locationId: uuid('location_id')
      .notNull()
      .references(() => stockLocations.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    quantity: doublePrecision().notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('stock_levels_pk').on(t.locationId, t.itemId)],
);

/** Append-only ledger. fromLocationId null = purchase/production; toLocationId null = consumed/lost. */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: id(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    quantity: doublePrecision().notNull(),
    fromLocationId: uuid('from_location_id').references(() => stockLocations.id),
    toLocationId: uuid('to_location_id').references(() => stockLocations.id),
    jobId: uuid('job_id').references(() => jobs.id),
    reason: text().notNull(),
    performedById: uuid('performed_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('stock_movements_item_idx').on(t.itemId, t.createdAt),
    check('stock_movements_positive', sql`${t.quantity} > 0`),
    check('stock_movements_has_side', sql`${t.fromLocationId} is not null or ${t.toLocationId} is not null`),
  ],
);

// ---------------------------------------------------------------- planning

export const dayPlans = pgTable(
  'day_plans',
  {
    id: id(),
    installerId: uuid('installer_id')
      .notNull()
      .references(() => users.id),
    vanId: uuid('van_id')
      .notNull()
      .references(() => vans.id),
    date: date({ mode: 'string' }).notNull(),
    status: dayPlanStatus().notNull().default('DRAFT'),
    totalDriveSeconds: integer('total_drive_seconds'),
    totalDistanceMeters: integer('total_distance_meters'),
    /** Problems the planner accepted when last changing the plan by hand. Empty after a planning run. */
    warnings: jsonb().$type<DayPlanWarning[]>().notNull().default([]),
    /** Last change by hand while the plan was published (see day_plan_changes). */
    changedAt: timestamp('changed_at', { withTimezone: true }),
    /** When the installer last confirmed they saw the plan; changes after this are still to see. */
    installerSeenAt: timestamp('installer_seen_at', { withTimezone: true }),
    /** Breaks the installer or planner added; each is a BREAK stop in the route. */
    breaks: jsonb().$type<DayPlanBreak[]>().notNull().default([]),
    /** The installer closed the working day (status DONE); open work went back to be planned. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedById: uuid('closed_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('day_plans_installer_date_uq').on(t.installerId, t.date)],
);

/**
 * What changed by hand in published day plans: one row per stop added, removed or moved in time
 * or order. Kept when the plan itself goes (its last stop was taken out), so installer and date
 * are stored too. The installer's notification reads these.
 */
export const dayPlanChanges = pgTable(
  'day_plan_changes',
  {
    id: id(),
    dayPlanId: uuid('day_plan_id').references(() => dayPlans.id, { onDelete: 'set null' }),
    installerId: uuid('installer_id')
      .notNull()
      .references(() => users.id),
    date: date({ mode: 'string' }).notNull(),
    kind: dayPlanChangeKind().notNull(),
    /** The stop; no reference, as it may be gone later. */
    routeStopId: uuid('route_stop_id'),
    projectId: uuid('project_id').references(() => projects.id),
    jobIds: uuid('job_ids').array().notNull(),
    previousArrival: timestamp('previous_arrival', { withTimezone: true }),
    plannedArrival: timestamp('planned_arrival', { withTimezone: true }),
    /** 0-based place among the plan's job stops, before and after. */
    previousPosition: integer('previous_position'),
    position: integer(),
    changedById: uuid('changed_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('day_plan_changes_installer_idx').on(t.installerId, t.date), index('day_plan_changes_plan_idx').on(t.dayPlanId, t.createdAt)],
);

/**
 * Changes the installer made to their own day (work taken from the backlog, taken out) and work
 * left open when they closed the day: the planner reviews them and the plans they affect.
 */
export const planningChanges = pgTable(
  'planning_changes',
  {
    id: id(),
    kind: planningChangeKind().notNull(),
    installerId: uuid('installer_id')
      .notNull()
      .references(() => users.id),
    /** The day the change was made to. */
    date: date({ mode: 'string' }).notNull(),
    dayPlanId: uuid('day_plan_id').references(() => dayPlans.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id),
    jobIds: uuid('job_ids').array().notNull(),
    /** The installer's remark (e.g. why the work stayed open). */
    note: text(),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedById: uuid('reviewed_by_id').references(() => users.id),
  },
  (t) => [index('planning_changes_open_idx').on(t.reviewedAt, t.createdAt)],
);

export const routeStops = pgTable(
  'route_stops',
  {
    id: id(),
    dayPlanId: uuid('day_plan_id')
      .notNull()
      .references(() => dayPlans.id, { onDelete: 'cascade' }),
    sequence: integer().notNull(),
    type: routeStopType().notNull(),
    /** Set for JOB stops: all jobs at this stop share the project. */
    projectId: uuid('project_id').references(() => projects.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    plannedArrival: timestamp('planned_arrival', { withTimezone: true }).notNull(),
    plannedDeparture: timestamp('planned_departure', { withTimezone: true }).notNull(),
    driveSecondsFromPrevious: integer('drive_seconds_from_previous').notNull().default(0),
    distanceMetersFromPrevious: integer('distance_meters_from_previous').notNull().default(0),
    arrivedAt: timestamp('arrived_at', { withTimezone: true }),
    /** For BREAK stops: the break in day_plans.breaks. */
    breakId: uuid('break_id'),
    departedAt: timestamp('departed_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('route_stops_plan_seq_uq').on(t.dayPlanId, t.sequence)],
);

export const routeStopJobs = pgTable(
  'route_stop_jobs',
  {
    routeStopId: uuid('route_stop_id')
      .notNull()
      .references(() => routeStops.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id),
    sequence: integer().notNull(),
  },
  (t) => [uniqueIndex('route_stop_jobs_uq').on(t.routeStopId, t.jobId)],
);

/** Items to load (positive) or unload (negative) at a warehouse stop, or the start-of-day load. */
export const routeStopLoads = pgTable(
  'route_stop_loads',
  {
    routeStopId: uuid('route_stop_id')
      .notNull()
      .references(() => routeStops.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id),
    quantity: doublePrecision().notNull(),
  },
  (t) => [uniqueIndex('route_stop_loads_uq').on(t.routeStopId, t.itemId)],
);

// ---------------------------------------------------------------- pricing & invoicing

export const priceListEntries = pgTable(
  'price_list_entries',
  {
    id: id(),
    /** Null = ImmoBoost default price, used when the company has no own entry. */
    immoCompanyId: uuid('immo_company_id').references(() => immoCompanies.id),
    jobTypeId: uuid('job_type_id')
      .notNull()
      .references(() => jobTypes.id),
    advertisementTypeId: uuid('advertisement_type_id')
      .notNull()
      .references(() => advertisementTypes.id),
    priceCents: integer('price_cents').notNull(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
  },
  (t) => [index('price_list_lookup_idx').on(t.immoCompanyId, t.jobTypeId, t.advertisementTypeId, t.validFrom)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    immoCompanyId: uuid('immo_company_id')
      .notNull()
      .references(() => immoCompanies.id),
    number: text().unique(),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    status: invoiceStatus().notNull().default('DRAFT'),
    subtotalCents: integer('subtotal_cents').notNull().default(0),
    vatCents: integer('vat_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    dueDate: date('due_date', { mode: 'string' }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    /** Belgian structured communication (12 digits, last two the mod 97 check), set when issued. */
    structuredReference: text('structured_reference').unique(),
    /** Sum of the payments on it. */
    paidCents: integer('paid_cents').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('invoices_company_idx').on(t.immoCompanyId, t.periodStart), index('invoices_status_due_idx').on(t.status, t.dueDate)],
);

export const invoiceLines = pgTable(
  'invoice_lines',
  {
    id: id(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => jobs.id),
    itemId: uuid('item_id').references(() => items.id),
    description: text().notNull(),
    quantity: doublePrecision().notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    surchargePercent: smallint('surcharge_percent').notNull().default(0),
    vatPercent: smallint('vat_percent').notNull(),
    lineTotalCents: integer('line_total_cents').notNull(),
  },
  (t) => [index('invoice_lines_invoice_idx').on(t.invoiceId)],
);

/**
 * Money received: incoming bank transfers (from a CODA statement or, later, a bank API) and
 * payments an admin registers by hand. The matcher puts each on the invoice its structured
 * communication names; the invoice's paidCents is the sum of its payments.
 */
export const payments = pgTable(
  'payments',
  {
    id: id(),
    invoiceId: uuid('invoice_id').references(() => invoices.id),
    amountCents: integer('amount_cents').notNull(),
    valueDate: date('value_date', { mode: 'string' }).notNull(),
    /** The structured communication as 12 digits, when the payer used one. */
    structuredReference: text('structured_reference'),
    /** Free communication, as the bank gave it. */
    communication: text(),
    counterpartyName: text('counterparty_name'),
    counterpartyAccount: text('counterparty_account'),
    /** The bank's own id of the transaction, so importing the same statement twice adds nothing. */
    bankReference: text('bank_reference').unique(),
    source: paymentSource().notNull(),
    match: paymentMatch().notNull(),
    note: text(),
    createdById: uuid('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('payments_invoice_idx').on(t.invoiceId), index('payments_match_idx').on(t.match)],
);

/** Each bank statement read: uploaded by an admin or picked up from the inbox, and what it gave. */
export const bankStatementImports = pgTable('bank_statement_imports', {
  id: id(),
  filename: text().notNull(),
  /** UPLOAD: by an admin on the payments screen; INBOX: picked up by the scheduled import. */
  source: text().notNull(),
  found: integer().notNull().default(0),
  duplicates: integer().notNull().default(0),
  matched: integer().notNull().default(0),
  deviating: integer().notNull().default(0),
  unmatched: integer().notNull().default(0),
  /** Why the file couldn't be read; it is then moved to failed/. */
  error: text(),
  importedById: uuid('imported_by_id').references(() => users.id),
  importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Payment reminders sent for an overdue invoice, oldest first: the late invoices' history. */
export const invoiceReminders = pgTable(
  'invoice_reminders',
  {
    id: id(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    /** 1 for the first reminder, 2 for the second… */
    level: smallint().notNull(),
    sentTo: text('sent_to').notNull(),
    /** What was still due when it was sent. */
    openCents: integer('open_cents').notNull(),
    note: text(),
    sentById: uuid('sent_by_id').references(() => users.id),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('invoice_reminders_invoice_idx').on(t.invoiceId)],
);

// ---------------------------------------------------------------- notifications

/**
 * Devices that receive push notifications for a user: one row per browser (or, later, app
 * install). Web Push needs the endpoint and its two keys; a native app token would go in
 * `endpoint` with another `kind`. Removed when the push service says the endpoint is gone.
 */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: pushSubscriptionKind().notNull().default('webpush'),
    endpoint: text().notNull().unique(),
    p256dh: text(),
    auth: text(),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    /** Last time a notification was delivered to it. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [
    index('push_subscriptions_user_idx').on(t.userId),
    check('push_subscriptions_webpush_keys', sql`${t.kind} <> 'webpush' or (${t.p256dh} is not null and ${t.auth} is not null)`),
  ],
);

// ---------------------------------------------------------------- nightly jobs

/** The jobs run every night just after midnight (see src/nightly). */
export const nightlyJob = pgEnum('nightly_job', ['PUBLISH_PLANS', 'RETURN_OPEN_WORK', 'CHECK_PAYMENTS']);
export const nightlyRunStatus = pgEnum('nightly_run_status', ['RUNNING', 'OK', 'FAILED']);

/** One thing a nightly job did (or failed to do), shown in the admin's job log. */
export type NightlyAction =
  | { kind: 'PLAN_PUBLISHED'; dayPlanId: string; installer: string; date: string; jobs: number }
  | { kind: 'DAY_CLOSED'; dayPlanId: string; installer: string; date: string; returnedJobs: number }
  | { kind: 'STATEMENT_READ'; filename: string; matched: number; deviating: number; unmatched: number; duplicates: number }
  | { kind: 'STATEMENT_FAILED'; filename: string; message: string }
  | { kind: 'PAYMENT_OK'; paymentId: string; invoiceNumber: string | null; company: string | null; amountCents: number }
  | {
      kind: 'PAYMENT_DEVIATING';
      paymentId: string;
      invoiceNumber: string | null;
      company: string | null;
      amountCents: number;
      totalCents: number;
      paidCents: number;
    }
  | { kind: 'PAYMENT_UNMATCHED'; paymentId: string; amountCents: number; counterparty: string | null; communication: string | null }
  | { kind: 'ERROR'; subject: string; message: string };

/**
 * Every run of a nightly job and what it did. A scheduled run is for the day that just ended
 * (`day`): at most one per job and day, which also stops two app instances running it twice.
 * Runs started by an admin are not limited.
 */
export const nightlyRuns = pgTable(
  'nightly_runs',
  {
    id: id(),
    job: nightlyJob().notNull(),
    day: date({ mode: 'string' }).notNull(),
    /** Null = scheduled; else the admin who started it. */
    startedById: uuid('started_by_id').references(() => users.id),
    status: nightlyRunStatus().notNull().default('RUNNING'),
    actions: jsonb().$type<NightlyAction[]>().notNull().default([]),
    error: text(),
    /** CHECK_PAYMENTS: bank payments recorded up to this moment were reported; the next check goes on from here. */
    checkedUntil: timestamp('checked_until', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('nightly_runs_scheduled_uq')
      .on(t.job, t.day)
      .where(sql`${t.startedById} is null`),
    index('nightly_runs_started_idx').on(t.startedAt),
  ],
);
