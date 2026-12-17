import { z } from 'zod';
import { latLngSchema as pointSchema } from '../common/geo.js';
import { addressSchema } from '../companies/companies.schemas.js';

export const createProjectSchema = z.strictObject({
  ...addressSchema.shape,
  location: pointSchema.nullable().optional(),
  /** Only for ImmoBoost admins creating on a company's behalf; immo users always create for their own. */
  immoCompanyId: z.uuid().optional(),
  /** Defaults to the creating agent. */
  responsibleAgentId: z.uuid().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
  purposeId: z.uuid(),
  realEstateTypeId: z.uuid(),
  /** Defaults to the configured default urgency. */
  urgencyId: z.uuid().optional(),
  accessNotes: z.string().trim().max(2000).nullable().optional(),
});
export type CreateProject = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .strictObject({
    responsibleAgentId: z.uuid(),
    reference: z.string().trim().max(100).nullable(),
    urgencyId: z.uuid(),
    accessNotes: z.string().trim().max(2000).nullable(),
    location: pointSchema.nullable(),
  })
  .partial();
export type UpdateProject = z.infer<typeof updateProjectSchema>;

export const listProjectsSchema = z.strictObject({
  /** open = everything not closed; closed = closed only. */
  state: z.enum(['open', 'closed', 'all']).default('open'),
  statusId: z.uuid().optional(),
  responsibleAgentId: z.uuid().optional(),
  immoCompanyId: z.uuid().optional(),
  /** Comma-separated company ids: a project of any of them. Immo users stay limited to their own company. */
  immoCompanyIds: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(200))
    .optional(),
  /** Street, city, postal code or reference. */
  q: z.string().trim().min(1).max(100).optional(),
  createdFrom: z.iso.date().optional(),
  createdTo: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** The `nextCursor` of the previous page. */
  cursor: z.string().max(200).optional(),
});
export type ListProjects = z.infer<typeof listProjectsSchema>;

export const addAdvertisementSchema = z.strictObject({
  typeId: z.uuid(),
  /**
   * The billboard to put on site (it becomes the advertisement's product): an active billboard of
   * the project's company that suits the type, the purpose and the project's real-estate type.
   */
  billboardId: z.uuid(),
  methodId: z.uuid().nullable().optional(),
  groundTypeId: z.uuid().nullable().optional(),
  widthCm: z.int().min(1).max(10_000).nullable().optional(),
  heightCm: z.int().min(1).max(10_000).nullable().optional(),
  mountingHeightCm: z.int().min(0).max(10_000).nullable().optional(),
  /** Defaults to the project's. */
  purposeId: z.uuid().optional(),
  /** Defaults to the project's. */
  urgencyId: z.uuid().optional(),
  placementNotes: z.string().trim().max(2000).nullable().optional(),
});
export type AddAdvertisement = z.infer<typeof addAdvertisementSchema>;

export const serviceRequestSchema = z.strictObject({
  jobTypeId: z.uuid(),
  description: z.string().trim().min(1).max(2000),
  urgencyId: z.uuid().optional(),
});
export type ServiceRequest = z.infer<typeof serviceRequestSchema>;

export const removalSchema = z.strictObject({ urgencyId: z.uuid().optional() });
export type Removal = z.infer<typeof removalSchema>;
