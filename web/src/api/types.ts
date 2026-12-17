export type Locale = 'nl' | 'fr' | 'en';
export type Role = 'IMMO_AGENT' | 'IMMO_ADMIN' | 'PLANNER' | 'INSTALLER' | 'ADMIN';
export type Labels = Record<Locale, string>;
export type LatLng = { lat: number; lng: number };
export type JobPhase = 'REQUESTED' | 'PLANNED' | 'IN_PROGRESS' | 'WORK_DONE' | 'ACCEPTED' | 'INVOICED' | 'CANCELLED';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Own phone number, for the call buttons of colleagues and customers. */
  phone?: string | null;
  role: Role;
  locale: Locale;
  immoCompanyId: string | null;
}

/** Someone this user can call about a job or project. */
export interface Contact {
  role: 'REQUESTER' | 'AGENT' | 'INSTALLER' | 'PLANNER';
  userId: string;
  name: string;
  phone: string;
  jobId: string | null;
}

/** A row of a configurable list (types, statuses, urgencies, …). */
export interface ConfigRow {
  id: string;
  code: string;
  label: Labels;
  sortOrder: number;
  active: boolean;
  phase?: string;
  effect?: string;
  color?: string | null;
  rank?: number;
  isDefault?: boolean;
  customerRequestable?: boolean;
  stickerApplicable?: boolean;
}

export type ListName =
  | 'purposes'
  | 'real-estate-types'
  | 'ground-types'
  | 'item-categories'
  | 'advertisement-types'
  | 'urgencies'
  | 'job-types'
  | 'job-statuses'
  | 'project-statuses'
  | 'advertisement-states';

export interface Config {
  lists: Record<ListName, ConfigRow[]>;
  settings: Record<string, unknown>;
}

export interface Address {
  street: string;
  houseNumber: string;
  box: string | null;
  postalCode: string;
  city: string;
  country?: string;
}

/**
 * One rule of a project's planning restriction: work there only on these weekdays (1 = Monday …
 * 7 = Sunday), wholly between `from` and `to` (HH:MM; null = start or end of the day).
 */
export interface PlanningRestrictionRule {
  weekdays: number[];
  from: string | null;
  to: string | null;
}

export interface Project extends Address {
  id: string;
  immoCompanyId: string;
  immoCompanyName: string;
  responsibleAgentId: string;
  reference: string | null;
  location: LatLng | null;
  purposeId: string;
  realEstateTypeId: string;
  urgencyId: string;
  statusId: string;
  phase: string;
  accessNotes: string | null;
  /** When work may be done there; null: any time. */
  planningRestriction?: PlanningRestrictionRule[] | null;
  createdAt: string;
}

export interface Advertisement {
  id: string;
  typeId: string;
  stateId: string;
  productItemId: string | null;
  methodId: string | null;
  groundTypeId: string | null;
  purposeId: string;
  urgencyId: string;
  widthCm: number | null;
  heightCm: number | null;
  hasSignedSticker: boolean;
  placementNotes: string | null;
  installedAt: string | null;
}

export interface ProjectJob {
  id: string;
  advertisementId: string;
  typeId: string;
  statusId: string;
  urgencyId: string;
  deadline: string;
  plannedDate: string | null;
  description: string | null;
  statusChangedAt: string;
  /** What it costs the immo company excl. VAT; null for installers. */
  price?: JobPrice | null;
}

export interface ProjectDetail extends Project {
  advertisements: Advertisement[];
  jobs: ProjectJob[];
  /** Who this user can call about the project. */
  contacts?: Contact[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Job {
  id: string;
  projectId: string;
  advertisementId: string;
  typeId: string;
  effect: string;
  statusId: string;
  phase: JobPhase;
  statusChangedAt: string;
  urgencyId: string;
  deadline: string;
  estimatedMinutes: number;
  description: string | null;
  assignedInstallerId: string | null;
  plannedDate: string | null;
  /** Still open when the installer closed (or left) that day; cleared once planned again. */
  returnedFromDate?: string | null;
  /** The first day of a concept plan the job is in; null when it is in none. */
  draftDate?: string | null;
  advertisementTypeId: string;
  immoCompanyId?: string;
  /** The installer confirmed other material quantities than planned when finishing. */
  materialDeviates?: boolean;
  address: Address;
  location: LatLng | null;
  /** When the project allows the work (null: any time). */
  planningRestriction?: PlanningRestrictionRule[] | null;
}

/** A material or tool line of a job: `quantity` is the plan (0 for a material the installer added), `usedQuantity` what they confirmed when finishing (null: not confirmed). */
export interface JobItemLine {
  itemId: string;
  sku: string;
  name: string;
  kind: string;
  unit?: string;
  direction: 'OUT' | 'IN';
  quantity: number;
  usedQuantity?: number | null;
  isBillboard?: boolean;
  /** A billboard's picture. */
  pictureUrl?: string | null;
}

export interface JobDetail extends Job {
  items: JobItemLine[];
  photos: { id: string; url: string; contentType: string; takenAt: string | null; createdAt: string; uploadedById: string; uploadedByName?: string | null }[];
  /** Status changes, oldest first: who made each (null: the app itself), when, and the remark. */
  history: { id: string; fromStatusId: string | null; toStatusId: string; changedById: string | null; changedByName?: string | null; automatic: boolean; comment: string | null; createdAt: string }[];
  price?: JobPrice | null;
  /** Who this user can call about the job. */
  contacts?: Contact[];
}

export interface NextStatus {
  toStatusId: string;
  requiresPhoto: boolean;
  requiresComment: boolean;
}

export interface Item {
  id: string;
  sku: string;
  name: string;
  kind: 'MATERIAL' | 'TOOL';
  immoCompanyId: string | null;
  advertisementTypeId: string | null;
  purposeId: string | null;
}

export interface InstallationMethod {
  id: string;
  code: string;
  label: Labels;
  installMinutes: number;
}

export interface PlanStop {
  id: string;
  sequence: number;
  type: 'START' | 'JOB' | 'WAREHOUSE' | 'END' | 'BREAK';
  /** For a BREAK stop: the break of the plan it is. */
  breakId?: string | null;
  plannedArrival: string;
  plannedDeparture: string;
  driveSecondsFromPrevious: number;
  distanceMetersFromPrevious: number;
  projectId: string | null;
  project:
    | (Address & { accessNotes: string | null; planningRestriction?: PlanningRestrictionRule[] | null; immoCompany: string | null; location: LatLng | null })
    | null;
  warehouse: { name: string; location: LatLng | null } | null;
  jobs: { id: string; typeId: string; statusId: string; phase: JobPhase; deadline: string; estimatedMinutes: number; description: string | null }[];
  loads: { itemId: string; sku: string; name: string; unit: string; quantity: number }[];
}

export interface DayPlan {
  id: string;
  date: string;
  status: 'DRAFT' | 'PUBLISHED' | 'IN_PROGRESS' | 'DONE';
  installerId: string;
  installerName: string;
  licensePlate: string;
  /** The van's home base, where the day starts and ends (the START and END stops). */
  home?: LatLng | null;
  totalDriveSeconds: number | null;
  totalDistanceMeters: number | null;
  // Always sent by the API; optional so the existing test fixtures stay valid.
  /** Problems the planner accepted when last changing the plan by hand. */
  warnings?: DayPlanWarning[];
  /** Last change by hand while published. */
  changedAt?: string | null;
  /** When the installer last confirmed seeing the plan (POST /day-plans/:id/seen). */
  installerSeenAt?: string | null;
  /** Changes since then, one per stop; empty when there is nothing new. */
  unseenChanges?: DayPlanChangeNotice[];
  /** Breaks, each a BREAK stop after the visit it follows (null: at the start). */
  breaks?: { id: string; afterStopId: string | null; minutes: number }[];
  /** The installer closed the working day. */
  closedAt?: string | null;
  stops: PlanStop[];
}

/** Open work near a day's route (GET /day-plans/:id/suggestions): one project, its open jobs. */
export interface DaySuggestion {
  projectId: string;
  address: Address;
  location: LatLng;
  distanceKm: number;
  deadline: string;
  urgencyRank: number;
  estimatedMinutes: number;
  planningRestriction?: PlanningRestrictionRule[] | null;
  /** Where it fits best among the day's visits. */
  position: number;
  jobs: { id: string; typeId: string; effect: string; deadline: string; estimatedMinutes: number; description: string | null; urgencyId: string; returnedFromDate: string | null }[];
}

/** What an installer changed in their day or left open, for the planner (GET /planning/changes). */
export interface PlanningChange {
  id: string;
  kind: 'NOT_COMPLETED' | 'TAKEN_FROM_BACKLOG' | 'REMOVED_BY_INSTALLER';
  installerId: string;
  installerName: string;
  date: string;
  dayPlanId: string | null;
  projectId: string | null;
  project: Address | null;
  jobIds: string[];
  jobs: { id: string; typeId: string; statusId: string; phase: JobPhase; deadline: string; plannedDate: string | null }[];
  note: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewedByName: string | null;
  /** The day planning to review because of it. */
  review: { installerId: string; date: string };
}

/** A stop added to, taken out of, or moved in a published plan since the installer last looked. */
export interface DayPlanChangeNotice {
  kind: 'STOP_ADDED' | 'STOP_REMOVED' | 'STOP_RESCHEDULED';
  routeStopId: string | null;
  projectId: string | null;
  jobIds: string[];
  project: Address | null;
  previousArrival: string | null;
  plannedArrival: string | null;
  previousPosition: number | null;
  position: number | null;
  changedAt: string;
}

/** A problem with a day plan; `code` picks the translated text, the numbers go in it. */
export type DayPlanWarning =
  | { code: 'DAY_TOO_LONG'; minutesLate: number }
  | { code: 'VAN_OVER_CAPACITY'; excessLiters: number; excessKg: number }
  | { code: 'NOT_WORKING' }
  | { code: 'ABSENT' }
  | { code: 'HOLIDAY' }
  | { code: 'DEADLINE'; jobId: string; deadline: string; daysLate: number }
  | { code: 'RESTRICTION'; jobId: string };

type PlanRef = { installerId: string; date: string; dayPlanId: string | null };

/** A warning about a change by hand (POST /planning/moves, DELETE /planning/stops/:id). */
export type PlanEditWarning = (DayPlanWarning & PlanRef) | { code: 'PUBLISHED_PLAN'; plans: PlanRef[] };

/** Body of POST /planning/moves: a stop already planned, or open jobs of one project. */
export type PlanningMove = ({ routeStopId: string } | { jobIds: string[] }) & {
  toInstallerId: string;
  toDate: string;
  /** 0-based place among the target plan's job stops, without the stop being moved. */
  position: number;
  force?: boolean;
};

/** 200 answer of a change by hand; a 409 answer has `{ warnings }` only, and nothing was saved. */
export interface PlanEditResult {
  dayPlans: DayPlan[];
  removedDayPlanIds: string[];
  warnings: PlanEditWarning[];
}

export interface PlanningRunResult {
  travelTimes: 'ROAD' | 'STRAIGHT_LINE';
  plans: { id: string; installerId: string; date: string; jobCount: number }[];
  unplanned: { jobId: string; reason: 'NO_LOCATION' | 'DOES_NOT_FIT' | 'NO_TIME' | 'DEPENDENCY' | 'RESTRICTION' }[];
}

// ---------------------------------------------------------------- administration

export interface AdminUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: Role;
  locale: Locale;
  immoCompanyId: string | null;
  active: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface Company extends Address {
  id: string;
  name: string;
  vatNumber: string | null;
  billingEmail: string | null;
  logoUrl: string | null;
  brandColor: string | null;
  defaultLocale: Locale;
  active: boolean;
}

/** A row of a configurable list with every column it may have. */
export type ConfigListRow = ConfigRow & Record<string, unknown>;

export interface Transition {
  id: string;
  fromStatusId: string;
  toStatusId: string;
  allowedRoles: Role[];
  requiresPhoto: boolean;
  requiresComment: boolean;
  autoAfterWorkingDays: number | null;
}

export interface Holiday {
  date: string;
  label: Labels;
}

export interface FullConfig extends Config {
  lists: Record<ListName, ConfigListRow[]>;
  jobStatusTransitions: Transition[];
  publicHolidays: Holiday[];
}

export interface CatalogItem extends Item {
  categoryId: string | null;
  isSignedSticker: boolean;
  locale: Locale | null;
  widthCm: number | null;
  heightCm: number | null;
  unit: string;
  volumeLiters: number;
  weightKg: number;
  unitPriceCents: number | null;
  active: boolean;
}

export interface MethodDetail extends InstallationMethod {
  description: string | null;
  advertisementTypeId: string;
  maxWidthCm: number | null;
  maxHeightCm: number | null;
  removeMinutes: number;
  serviceMinutes: number;
  active: boolean;
  groundTypeIds: string[];
  realEstateTypeIds: string[];
  items: { itemId: string; sku: string; name: string; kind: string; quantity: number; returnedOnRemoval: boolean }[];
}

export interface Warehouse extends Address {
  id: string;
  name: string;
  location: LatLng | null;
  active: boolean;
  stockLocationId: string | null;
}

export interface Van extends Address {
  id: string;
  licensePlate: string;
  name: string | null;
  installerId: string | null;
  location: LatLng | null;
  capacityLiters: number;
  maxPayloadKg: number;
  active: boolean;
  stockLocationId: string | null;
}

export interface StockLocation {
  id: string;
  type: 'WAREHOUSE' | 'VAN' | 'SITE';
  warehouseName: string | null;
  vanPlate: string | null;
  installerId: string | null;
  projectAddress: string | null;
}

export interface StockLevel {
  locationId: string;
  itemId: string;
  sku: string;
  name: string;
  kind: string;
  unit: string;
  quantity: number;
}

export interface StockMovement {
  id: string;
  itemId: string;
  quantity: number;
  fromLocationId: string | null;
  toLocationId: string | null;
  jobId: string | null;
  reason: string;
  createdAt: string;
}

export interface ScheduleRow {
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface Absence {
  id: string;
  startDate: string;
  endDate: string;
  reason: string | null;
}

/** An address found by the address search. houseNumber is empty for a street. */
export interface AddressSuggestion {
  label: string;
  street: string;
  houseNumber: string;
  postalCode: string;
  city: string;
  location: LatLng;
}

export interface MaterialPrice {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

/** What a job costs the immo company, excl. VAT. workCents is null when the price list has no price for it. */
export interface JobPrice {
  workCents: number | null;
  surchargePercent: number;
  surchargeCents: number;
  materials: MaterialPrice[];
  totalCents: number;
}

export interface PriceListEntry {
  id: string;
  immoCompanyId: string | null;
  jobTypeId: string;
  advertisementTypeId: string;
  priceCents: number;
  validFrom: string;
  validTo: string | null;
}

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'CANCELLED';

export interface Invoice {
  id: string;
  immoCompanyId: string;
  companyName: string;
  number: string | null;
  status: InvoiceStatus;
  periodStart: string;
  periodEnd: string;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  issuedAt: string | null;
  dueDate: string | null;
  paidAt: string | null;
  createdAt: string;
  jobCount: number;
  /** 12 digits, once issued: the Belgian structured communication. */
  structuredReference: string | null;
  /** Sum of the payments received on it. */
  paidCents: number;
  billingEmail?: string | null;
  reminderCount: number;
  lastReminderAt: string | null;
}

export type PaymentMatch = 'MATCHED' | 'DEVIATING' | 'UNMATCHED' | 'IGNORED';

/** Money received (GET /payments, /invoices/:id/payments). */
export interface Payment {
  id: string;
  invoiceId: string | null;
  amountCents: number;
  valueDate: string;
  structuredReference: string | null;
  communication: string | null;
  counterpartyName: string | null;
  counterpartyAccount: string | null;
  source: 'MANUAL' | 'CODA' | 'BANK_API';
  match: PaymentMatch;
  note: string | null;
  createdAt: string;
  invoiceNumber?: string | null;
  companyName?: string | null;
}

/** The figures on the invoicing tiles (GET /invoices/counts). */
export interface InvoicingCounts {
  uninvoiced: number;
  invoices: number;
  unpaidCents: number;
  late: number;
  deviating: number;
  unmatchedPayments: number;
}

/** What a bank statement import did (POST /payments/import). */
export interface PaymentImport {
  found: number;
  duplicates: number;
  matched: number;
  deviating: number;
  unmatched: number;
}

/** A bank statement read (GET /payments/imports). */
export interface StatementImport extends PaymentImport {
  id: string;
  filename: string;
  source: 'UPLOAD' | 'INBOX';
  error: string | null;
  importedAt: string;
}

/** A payment reminder sent for an invoice. */
export interface InvoiceReminder {
  id: string;
  level: number;
  sentTo: string;
  openCents: number;
  note: string | null;
  sentAt: string;
  sentByName: string | null;
}

export interface InvoiceLine {
  id: string;
  jobId: string | null;
  itemId: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  surchargePercent: number;
  vatPercent: number;
  lineTotalCents: number;
  projectId: string | null;
  plannedDate: string | null;
}

export interface InvoiceDetail extends Invoice {
  lines: InvoiceLine[];
}

/** An accepted job on no issued invoice yet. draftInvoiceId only for ImmoBoost. */
export interface UninvoicedJob {
  id: string;
  projectId: string;
  immoCompanyId: string;
  typeId: string;
  advertisementTypeId: string;
  statusId: string;
  plannedDate: string | null;
  day: string;
  address: Address;
  reference: string | null;
  price: JobPrice;
  draftInvoiceId?: string | null;
}

/** One line of a job's or project's log (GET /jobs/:id/log, /projects/:id/log): an internal comment or a status step. */
export type LogEntry =
  | { kind: 'COMMENT'; id: string; jobId: string | null; jobTypeId: string | null; authorId: string; authorName: string | null; body: string; createdAt: string }
  | {
      kind: 'STATUS';
      id: string;
      jobId: string;
      jobTypeId: string;
      fromStatusId: string | null;
      toStatusId: string;
      changedById: string | null;
      changedByName: string | null;
      automatic: boolean;
      comment: string | null;
      createdAt: string;
    };

/** A billboard: the board an advertisement puts on site, one customer's. Null criteria = generic. */
export interface Billboard {
  id: string;
  sku: string;
  name: string;
  immoCompanyId: string;
  immoCompanyName: string;
  advertisementTypeId: string | null;
  purposeId: string | null;
  realEstateTypeId: string | null;
  widthCm: number | null;
  heightCm: number | null;
  volumeLiters: number;
  weightKg: number;
  unitPriceCents: number | null;
  active: boolean;
  pictureUrl: string | null;
}

/** In the overview: with its stock and how many jobs use it (0 = it can be deleted). */
export interface BillboardRow extends Billboard {
  stock: { warehouse: number; vans: number; sites: number };
  jobCount: number;
}

/** The billboards of a day plan: to bring (with what the van holds now), to bring back, and per job. */
export interface DayBillboards {
  bring: (Billboard & { quantity: number; inVan: number })[];
  bringBack: (Billboard & { quantity: number; inVan: number })[];
  jobs: Record<string, { direction: 'OUT' | 'IN'; quantity: number; billboard: Billboard }[]>;
}

/** The jobs run every night just after midnight. */
export type NightlyJob = 'PUBLISH_PLANS' | 'RETURN_OPEN_WORK' | 'CHECK_PAYMENTS';

/** One thing a nightly job did (or failed to do). */
export type NightlyAction =
  | { kind: 'PLAN_PUBLISHED'; dayPlanId: string; installer: string; date: string; jobs: number }
  | { kind: 'DAY_CLOSED'; dayPlanId: string; installer: string; date: string; returnedJobs: number }
  | { kind: 'STATEMENT_READ'; filename: string; matched: number; deviating: number; unmatched: number; duplicates: number }
  | { kind: 'STATEMENT_FAILED'; filename: string; message: string }
  | { kind: 'PAYMENT_OK'; paymentId: string; invoiceNumber: string | null; company: string | null; amountCents: number }
  | { kind: 'PAYMENT_DEVIATING'; paymentId: string; invoiceNumber: string | null; company: string | null; amountCents: number; totalCents: number; paidCents: number }
  | { kind: 'PAYMENT_UNMATCHED'; paymentId: string; amountCents: number; counterparty: string | null; communication: string | null }
  | { kind: 'ERROR'; subject: string; message: string };

/** A run of a nightly job, in the admin's job log. */
export interface NightlyRun {
  id: string;
  job: NightlyJob;
  /** The day that ended when it ran. */
  day: string;
  status: 'RUNNING' | 'OK' | 'FAILED';
  actions: NightlyAction[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  /** Null when scheduled. */
  startedBy: { id: string; firstName: string; lastName: string } | null;
}
