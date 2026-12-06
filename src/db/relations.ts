import { defineRelations } from 'drizzle-orm';
import * as schema from './schema.js';

/** Only needed for relational queries (db.query.*); foreign keys come from references(). */
export const relations = defineRelations(schema, (r) => ({
  immoCompanies: {
    users: r.many.users(),
    projects: r.many.projects(),
  },
  users: {
    immoCompany: r.one.immoCompanies({ from: r.users.immoCompanyId, to: r.immoCompanies.id }),
  },
  projects: {
    immoCompany: r.one.immoCompanies({ from: r.projects.immoCompanyId, to: r.immoCompanies.id }),
    responsibleAgent: r.one.users({ from: r.projects.responsibleAgentId, to: r.users.id }),
    advertisements: r.many.advertisements(),
    jobs: r.many.jobs(),
  },
  advertisements: {
    project: r.one.projects({ from: r.advertisements.projectId, to: r.projects.id }),
    productItem: r.one.items({ from: r.advertisements.productItemId, to: r.items.id }),
    method: r.one.installationMethods({ from: r.advertisements.methodId, to: r.installationMethods.id }),
    jobs: r.many.jobs(),
  },
  jobs: {
    advertisement: r.one.advertisements({ from: r.jobs.advertisementId, to: r.advertisements.id }),
    project: r.one.projects({ from: r.jobs.projectId, to: r.projects.id }),
    items: r.many.jobItems(),
    photos: r.many.jobPhotos(),
  },
  jobItems: {
    job: r.one.jobs({ from: r.jobItems.jobId, to: r.jobs.id }),
    item: r.one.items({ from: r.jobItems.itemId, to: r.items.id }),
  },
  jobPhotos: {
    job: r.one.jobs({ from: r.jobPhotos.jobId, to: r.jobs.id }),
  },
  installationMethods: {
    items: r.many.methodItems(),
  },
  methodItems: {
    method: r.one.installationMethods({ from: r.methodItems.methodId, to: r.installationMethods.id }),
    item: r.one.items({ from: r.methodItems.itemId, to: r.items.id }),
  },
  dayPlans: {
    stops: r.many.routeStops(),
  },
  routeStops: {
    dayPlan: r.one.dayPlans({ from: r.routeStops.dayPlanId, to: r.dayPlans.id }),
    jobs: r.many.routeStopJobs(),
    loads: r.many.routeStopLoads(),
  },
  routeStopJobs: {
    routeStop: r.one.routeStops({ from: r.routeStopJobs.routeStopId, to: r.routeStops.id }),
    job: r.one.jobs({ from: r.routeStopJobs.jobId, to: r.jobs.id }),
  },
  routeStopLoads: {
    routeStop: r.one.routeStops({ from: r.routeStopLoads.routeStopId, to: r.routeStops.id }),
  },
}));
