import { z } from 'zod';

export const createInvoiceSchema = z.strictObject({
  immoCompanyId: z.uuid(),
  jobIds: z.array(z.uuid()).min(1).max(1000),
});
export type CreateInvoice = z.infer<typeof createInvoiceSchema>;

export const addJobsSchema = z.strictObject({ jobIds: z.array(z.uuid()).min(1).max(1000) });
export type AddJobs = z.infer<typeof addJobsSchema>;

export const listInvoicesSchema = z.strictObject({
  immoCompanyId: z.uuid().optional(),
  status: z.enum(['DRAFT', 'ISSUED', 'PAID', 'CANCELLED']).optional(),
});
export type ListInvoices = z.infer<typeof listInvoicesSchema>;

export const uninvoicedSchema = z.strictObject({ immoCompanyId: z.uuid().optional() });
export type Uninvoiced = z.infer<typeof uninvoicedSchema>;
